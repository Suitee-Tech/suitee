package middleware

import (
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/metrics"
)

const (
	defaultGeneralRateLimit = 3000
	authRateLimit           = 20
	aiRateLimit             = 30
	refillInterval          = time.Minute
)

// generalRateLimit is resolved once at startup so the env var is read
// before any middleware handler runs (avoiding per-request os.Getenv).
var generalRateLimit = resolveGeneralRateLimit()

func resolveGeneralRateLimit() int {
	if v := strings.TrimSpace(os.Getenv("GATEWAY_RATE_LIMIT_PER_MIN")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return defaultGeneralRateLimit
}

type IPRateLimiter struct {
	mu          sync.Mutex
	visitors    map[string]*visitorEntry
	cleanupOnce sync.Once
}

type visitorEntry struct {
	tokens   int
	lastSeen time.Time
}

func NewIPRateLimiter() *IPRateLimiter {
	return &IPRateLimiter{visitors: make(map[string]*visitorEntry)}
}

func (l *IPRateLimiter) Middleware() gin.HandlerFunc {
	l.cleanupOnce.Do(func() {
		go func() {
			for {
				time.Sleep(5 * time.Minute)
				l.mu.Lock()
				for ip, v := range l.visitors {
					if time.Since(v.lastSeen) > 2*time.Hour {
						delete(l.visitors, ip)
					}
				}
				l.mu.Unlock()
			}
		}()
	})

	return func(c *gin.Context) {
		ip := c.ClientIP()
		path := c.Request.URL.Path
		tenantHeader := c.GetHeader("X-Tenant-Id")

		if !strings.HasPrefix(path, "/api/") {
			c.Next()
			return
		}

		limit := generalRateLimit
		interval := refillInterval
		endpointGroup := "general"
		if strings.HasPrefix(path, "/api/v1/auth/login") ||
			strings.HasPrefix(path, "/api/v1/auth/register") ||
			strings.HasPrefix(path, "/api/v1/auth/forgot-password") {
			limit = authRateLimit
			endpointGroup = "auth"
		}
		if strings.HasPrefix(path, "/api/v1/ai/") {
			limit = aiRateLimit
			interval = time.Hour
			endpointGroup = "ai"
		}

		if path == "/api/v1/client-errors" {
			limit = 20
			endpointGroup = "diagnostics"
			tenantHeader = "" // untrusted headers cannot rotate diagnostic buckets
		}

		key := ip
		if tenantHeader != "" {
			key = key + "|" + tenantHeader
		}
		if limit == authRateLimit {
			key = ip + ":auth"
			if tenantHeader != "" {
				key = ip + "|" + tenantHeader + ":auth"
			}
		}

		if endpointGroup == "diagnostics" {
			key = ip + ":diagnostics"
		}

		l.mu.Lock()
		v, exists := l.visitors[key]
		if !exists {
			l.visitors[key] = &visitorEntry{tokens: limit, lastSeen: time.Now()}
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", strconv.Itoa(limit-1))
			l.visitors[key].tokens-- // consume one token for this request
			l.mu.Unlock()
			c.Next()
			return
		}

		// Refill before consuming so newly added tokens are available
		// immediately. This is especially important for concurrent requests
		// arriving within the same sub-interval (e.g. dashboard page load).
		elapsed := time.Since(v.lastSeen)
		refill := int(elapsed / (interval / time.Duration(limit)))
		if refill > 0 {
			v.tokens += refill
			if v.tokens > limit {
				v.tokens = limit
			}
		}
		v.lastSeen = time.Now()

		if v.tokens <= 0 {
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", "0")
			c.Header("Retry-After", "60")
			l.mu.Unlock()
			rateLimitKey := tenantHeader
			if rateLimitKey == "" {
				rateLimitKey = "ip:" + ip
			}
			metrics.IncRateLimitRejected(rateLimitKey, endpointGroup)
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error":          "rate limit exceeded, please try again later",
				"endpoint_group": endpointGroup,
				"retry_after_s":  60,
			})
			return
		}

		c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
		c.Header("X-RateLimit-Remaining", strconv.Itoa(v.tokens-1))
		v.tokens--
		l.mu.Unlock()
		c.Next()
	}
}
