package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/repositories"
	pkgconfig "github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/health"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/tracing"
	"github.com/redis/go-redis/v9"
)

var rdb *redis.Client

type responseBodyWriter struct {
	gin.ResponseWriter
	body *bytes.Buffer
}

func (w responseBodyWriter) Write(b []byte) (int, error) {
	w.body.Write(b)
	return w.ResponseWriter.Write(b)
}

func buildDevCorsOrigins(frontendURL string) []string {
	out := make([]string, 0)
	seen := map[string]struct{}{}
	add := func(origin string) {
		origin = strings.TrimSpace(origin)
		if origin == "" {
			return
		}
		if _, ok := seen[origin]; ok {
			return
		}
		seen[origin] = struct{}{}
		out = append(out, origin)
	}

	add(frontendURL)
	add("http://localhost:5173")
	add("http://localhost:5174")
	add("http://127.0.0.1:5173")
	add("http://127.0.0.1:5174")

	if frontendURL != "" {
		if u, err := url.Parse(frontendURL); err == nil {
			scheme := u.Scheme
			if scheme == "" {
				scheme = "http"
			}
			host := u.Hostname()
			if host == "localhost" || host == "127.0.0.1" {
				add((&url.URL{Scheme: scheme, Host: host + ":5173"}).String())
				add((&url.URL{Scheme: scheme, Host: host + ":5174"}).String())
			}
		}
	}

	return out
}

func redisCacheMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if rdb == nil || c.Request.Method != http.MethodGet {
			c.Next()
			return
		}

		if !strings.HasPrefix(c.Request.URL.Path, "/api/") {
			c.Next()
			return
		}

		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/ai/") {
			c.Next()
			return
		}

		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			authHeader = c.Query("token")
		}

		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/auth") {
			c.Next()
			return
		}

		tenantHeader := c.GetHeader("X-Tenant-Id")
		rawKey := c.Request.URL.Path + "?" + c.Request.URL.RawQuery + "|" + tenantHeader + "|" + authHeader
		hash := sha256.Sum256([]byte(rawKey))
		cacheKey := "gateway:cache:" + hex.EncodeToString(hash[:])

		ctx := context.Background()
		cachedResp, err := rdb.Get(ctx, cacheKey).Result()
		if err == nil && cachedResp != "" {
			c.Header("X-Cache", "HIT")
			c.Header("Content-Type", "application/json")
			c.String(http.StatusOK, cachedResp)
			c.Abort()
			return
		}

		w := &responseBodyWriter{body: bytes.NewBufferString(""), ResponseWriter: c.Writer}
		c.Writer = w

		c.Next()

		if c.Writer.Status() == http.StatusOK {
			rdb.Set(ctx, cacheKey, w.body.String(), 10*time.Second)
		}
	}
}

func main() {
	cfg := gwconfig.Load()

	shutdown, err := tracing.InitProvider("gateway")
	if err == nil {
		defer func() { _ = shutdown(context.Background()) }()
	} else {
		log.Printf("Failed to initialize OpenTelemetry: %v", err)
	}

	r := gin.Default()
	r.Use(pkgmw.RequestID())
	r.Use(tracing.Middleware("gateway"))
	r.Use(metrics.GinMiddleware("gateway"))
	r.Use(pkgmw.RequestTimeout(60 * time.Second))
	r.RedirectTrailingSlash = false
	readiness := health.NewReadinessChecker()
	if rdb != nil {
		readiness.Add(health.NewRedisChecker(rdb))
	}
	health.RegisterGin(r, "gateway", readiness)
	deep := health.NewReadinessChecker()
	if rdb != nil {
		deep.Add(health.NewRedisDeepChecker(rdb, "health:probe:gateway"))
	}
	health.RegisterDeepGin(r, "gateway", deep)

	r.GET("/metrics", metrics.Handler())

	isRelease := strings.EqualFold(cfg.AppMode, "release") || strings.EqualFold(cfg.AppEnv, "production") || strings.EqualFold(cfg.AppEnv, "prod")

	parsedOrigins := make([]string, 0)
	for _, o := range strings.Split(cfg.CORSAllowedOrigins, ",") {
		o = strings.TrimSpace(o)
		if o != "" {
			parsedOrigins = append(parsedOrigins, o)
		}
	}

	var origins []string
	if isRelease {
		if len(parsedOrigins) == 0 {
			log.Fatalf("CORS origins must be configured via CORS_ALLOWED_ORIGINS/ALLOWED_ORIGINS in release mode")
		}
		for _, o := range parsedOrigins {
			if o == "*" {
				log.Fatalf("CORS wildcard origin is not allowed in release mode")
			}
		}
		origins = parsedOrigins
	} else if len(parsedOrigins) > 0 {
		origins = parsedOrigins
	} else {
		origins = buildDevCorsOrigins(cfg.FrontendCORSURL)
	}

	r.Use(pkgmw.SetupCORS(pkgconfig.CORSConfig{
		AllowedOrigins:   origins,
		AllowedHeaders:   []string{"Origin", "Content-Length", "Content-Type", "Authorization", "X-Auth-Version", "X-Tenant-Id", "X-Idempotency-Key"},
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowCredentials: true,
	}))

	r.Use(pkgmw.SecurityHeaders())

	rdb = repositories.NewRedisClient(cfg.RedisURI)
	r.Use(redisCacheMiddleware())
	r.Use(rateLimitMiddleware())

	r.Any("/portal", reverseProxy(cfg.FrontendURL))
	r.Any("/portal/*path", reverseProxy(cfg.FrontendURL))
	r.Any("/assets/*path", reverseProxy(cfg.FrontendURL))

	r.Any("/api/v1/auth", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/auth/*path", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/companies", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/companies/*path", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/settings", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/settings/*path", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/lgpd", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/lgpd/*path", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/audit-trail", reverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/audit-trail/*path", reverseProxy(cfg.AuthServiceURL))

	r.Any("/api/v1/commissions", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/commissions/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/invoices", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/invoices/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/transactions", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/transactions/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/charges", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/charges/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/rental-charge-configs", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/rental-charge-configs/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/rentals", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/rentals/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/transfers", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/transfers/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/collections", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/collections/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/delinquency", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/delinquency/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/payments", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/payments/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/webhooks", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/webhooks/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/fiscal", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/fiscal/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/reminder-rules", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/reminder-rules/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/sale-billing-plans", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/sale-billing-plans/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/payout-orders", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/payout-orders/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/utility-accounts", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/utility-accounts/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/withdrawals", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/withdrawals/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/reports", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/reports/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/platform-subscription", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/platform-subscription/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/financial-settings", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/financial-settings/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/commission-rules", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/commission-rules/*path", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/proofs", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/owner-statements", reverseProxy(cfg.FinancialServiceURL))
	r.Any("/api/v1/owner-statements/*path", reverseProxy(cfg.FinancialServiceURL))

	r.Any("/api/v1/leads", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/leads/*path", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/brokers", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/brokers/*path", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers/*path", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports", reverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports/*path", reverseProxy(cfg.CRMServiceURL))

	r.Any("/api/v1/deals", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/deals/*path", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contracts", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contracts/*path", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/deal/internal", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/deal/internal/*path", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contract-templates", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contract-templates/*path", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/documents", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/documents/*path", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/portal", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/portal/*path", reverseProxy(cfg.DealServiceURL))

	clientPortalRouter := func(c *gin.Context) {
		path := c.Param("path")
		switch {
		case strings.HasPrefix(path, "/rentals"),
			strings.HasPrefix(path, "/transfers"),
			strings.HasPrefix(path, "/charges"),
			strings.HasPrefix(path, "/informes"),
			strings.HasPrefix(path, "/owner-statements"):
			reverseProxy(cfg.FinancialServiceURL)(c)
			return
		}
		reverseProxy(cfg.DealServiceURL)(c)
	}
	r.Any("/api/v1/client-portal", reverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/client-portal/*path", clientPortalRouter)

	r.Any("/api/v1/messages", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/messages/*path", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/channels", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/channels/*path", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/templates", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/templates/*path", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/metrics", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/metrics/*path", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/notifications", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/notifications/*path", reverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/ws", reverseProxy(cfg.CommServiceURL))
	r.Any("/uploads/*path", reverseProxy(cfg.CommServiceURL))

	r.Any("/api/v1/maintenance", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/maintenance/*path", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/tickets", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/tickets/*path", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/keys", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/keys/*path", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/inspections", reverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/inspections/*path", reverseProxy(cfg.OpsServiceURL))

	r.Any("/api/v1/appointments", reverseProxy(cfg.CalendarServiceURL))
	r.Any("/api/v1/appointments/*path", reverseProxy(cfg.CalendarServiceURL))

	r.Any("/api/v1/portals", reverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portals/*path", reverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/integrations", reverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/integrations/*path", reverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portal-stats", reverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portal-stats/*path", reverseProxy(cfg.PortalServiceURL))

	r.Any("/api/v1/ai/chat", streamingReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations", reverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations/*path", reverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/suggestions", reverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/health", reverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/tools", reverseProxy(cfg.AIServiceURL))

	r.Any("/api/v1/signature", reverseProxy(cfg.SignatureServiceURL))
	r.Any("/api/v1/signature/*path", reverseProxy(cfg.SignatureServiceURL))
	r.Any("/webhooks/clicksign", reverseProxy(cfg.SignatureServiceURL))

	r.Any("/api/v1/properties", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/properties/*path", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/captacao", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/captacao/*path", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/partnerships", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/partnerships/*path", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/company-settings", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/company-settings/*path", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/me/permissions", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/me/permissions/*path", reverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/health", reverseProxy(cfg.CoreServiceURL))

	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "ok",
			"service": "gateway",
		})
	})

	log.Printf("Gateway running on port %s", cfg.Port)
	log.Printf("Auth Service: %s", cfg.AuthServiceURL)
	log.Printf("Core Service: %s", cfg.CoreServiceURL)
	log.Printf("Financial Service: %s", cfg.FinancialServiceURL)
	log.Printf("CRM Service: %s", cfg.CRMServiceURL)
	log.Printf("Deal Service: %s", cfg.DealServiceURL)
	log.Printf("Comm Service: %s", cfg.CommServiceURL)
	log.Printf("Ops Service: %s", cfg.OpsServiceURL)
	log.Printf("Calendar Service: %s", cfg.CalendarServiceURL)
	log.Printf("Portal Service: %s", cfg.PortalServiceURL)
	log.Printf("AI Service: %s", cfg.AIServiceURL)
	log.Printf("Signature Service: %s", cfg.SignatureServiceURL)

	if err := r.Run(":" + cfg.Port); err != nil {
		panic(err)
	}
}

func reverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		ResponseHeaderTimeout: 30 * time.Second,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))

		if c.GetHeader("Upgrade") == "websocket" {
			c.Request.Header.Set("Connection", "Upgrade")
			c.Request.Header.Set("Upgrade", "websocket")
		}

		proxy.ServeHTTP(c.Writer, c.Request)
	}
}

func streamingReverseProxy(target string) gin.HandlerFunc {
	targetURL, err := url.Parse(target)
	if err != nil {
		log.Fatalf("Error parsing target URL %s: %v", target, err)
	}

	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	proxy.Transport = &http.Transport{
		ResponseHeaderTimeout: 2 * time.Minute,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
	}
	proxy.FlushInterval = -1
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, e error) {
		log.Printf("Reverse proxy error target=%s method=%s path=%s err=%v", targetURL.String(), r.Method, r.URL.Path, e)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_, _ = w.Write([]byte(`{"success":false,"message":"Bad Gateway","statusCode":502,"data":null}`))
	}

	return func(c *gin.Context) {
		c.Request.Header.Set("X-Forwarded-Host", c.Request.Header.Get("Host"))
		proxy.ServeHTTP(c.Writer, c.Request)
	}
}

type ipLimiter struct {
	mu       sync.Mutex
	visitors map[string]*visitorEntry
}

type visitorEntry struct {
	tokens   int
	lastSeen time.Time
}

var limiter = &ipLimiter{visitors: make(map[string]*visitorEntry)}

const (
	generalRateLimit = 600
	authRateLimit    = 20
	aiRateLimit      = 30
	refillInterval   = time.Minute
)

func rateLimitMiddleware() gin.HandlerFunc {
	go func() {
		for {
			time.Sleep(5 * time.Minute)
			limiter.mu.Lock()
			for ip, v := range limiter.visitors {
				if time.Since(v.lastSeen) > 2*time.Hour {
					delete(limiter.visitors, ip)
				}
			}
			limiter.mu.Unlock()
		}
	}()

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

		limiter.mu.Lock()
		v, exists := limiter.visitors[key]
		if !exists {
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", strconv.Itoa(limit-1))
			limiter.visitors[key] = &visitorEntry{tokens: limit - 1, lastSeen: time.Now()}
			limiter.mu.Unlock()
			c.Next()
			return
		}

		elapsed := time.Since(v.lastSeen)
		refill := int(elapsed / (interval / time.Duration(limit)))
		if refill > 0 {
			v.tokens += refill
			if v.tokens > limit {
				v.tokens = limit
			}
			v.lastSeen = time.Now()
		}

		if v.tokens <= 0 {
			c.Header("X-RateLimit-Limit", strconv.Itoa(limit))
			c.Header("X-RateLimit-Remaining", "0")
			c.Header("Retry-After", "60")
			limiter.mu.Unlock()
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
		limiter.mu.Unlock()
		c.Next()
	}
}
