package middleware

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
)

type cachedHTTPResponse struct {
	ContentType string `json:"content_type"`
	Body        string `json:"body"`
}

const maxCachedResponseBytes = 1 << 20 // 1 MiB

type responseBodyWriter struct {
	gin.ResponseWriter
	body     *bytes.Buffer
	overflow bool
}

func (w *responseBodyWriter) Write(b []byte) (int, error) {
	if !w.overflow {
		if w.body.Len()+len(b) <= maxCachedResponseBytes {
			w.body.Write(b)
		} else {
			w.overflow = true
			w.body.Reset()
		}
	}
	return w.ResponseWriter.Write(b)
}

func headerContainsCacheDirective(headerVal string, directives ...string) bool {
	if headerVal == "" {
		return false
	}
	for _, part := range strings.Split(strings.ToLower(headerVal), ",") {
		trimmed := strings.TrimSpace(part)
		for _, d := range directives {
			if trimmed == d {
				return true
			}
		}
	}
	return false
}

func RedisCache(rdb *redis.Client) gin.HandlerFunc {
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

		if strings.EqualFold(c.GetHeader("Upgrade"), "websocket") || c.GetHeader("Sec-WebSocket-Key") != "" || c.GetHeader("Sec-WebSocket-Protocol") != "" {
			c.Next()
			return
		}

		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			authHeader = c.Query("token")
		}
		// Mutable authenticated state must reach its owning service on each
		// read: a token-specific cache cannot observe another actor's write or
		// re-evaluate authorization. Internal-key, API-key, or Cookie-bearing
		// requests must never seed a shared public cache entry either.
		if authHeader != "" ||
			c.GetHeader("X-Internal-Key") != "" ||
			c.GetHeader("X-Api-Key") != "" ||
			c.GetHeader("Cookie") != "" {
			c.Header("Cache-Control", "private, no-store")
			c.Next()
			return
		}

		if strings.HasPrefix(c.Request.URL.Path, "/api/v1/auth") {
			c.Next()
			return
		}

		if headerContainsCacheDirective(c.GetHeader("Cache-Control"), "no-store") {
			c.Next()
			return
		}

		tenantHeader := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Tenant-Id")))
		siteHost := strings.ToLower(strings.TrimSpace(c.GetHeader("X-Site-Host")))
		reqHost := strings.ToLower(strings.TrimSpace(c.Request.Host))
		origin := strings.ToLower(strings.TrimSpace(c.GetHeader("Origin")))
		rawKey := c.Request.URL.Path + "?" + c.Request.URL.RawQuery + "|" + tenantHeader + "|" + siteHost + "|" + reqHost + "|" + origin + "|" + authHeader
		hash := sha256.Sum256([]byte(rawKey))
		cacheKey := "gateway:cache:" + hex.EncodeToString(hash[:])

		ctx := c.Request.Context()
		cachedResp, err := rdb.Get(ctx, cacheKey).Result()
		if err == nil && cachedResp != "" {
			c.Header("X-Cache", "HIT")
			var entry cachedHTTPResponse
			if err := json.Unmarshal([]byte(cachedResp), &entry); err == nil && entry.ContentType != "" {
				c.Data(http.StatusOK, entry.ContentType, []byte(entry.Body))
			} else {
				c.Data(http.StatusOK, "application/json", []byte(cachedResp))
			}
			c.Abort()
			return
		}

		w := &responseBodyWriter{body: bytes.NewBufferString(""), ResponseWriter: c.Writer}
		c.Writer = w

		c.Next()

		if c.Writer.Status() == http.StatusOK && !w.overflow {
			respCC := c.Writer.Header().Get("Cache-Control")
			if headerContainsCacheDirective(respCC, "no-store", "private") || c.Writer.Header().Get("Set-Cookie") != "" {
				return
			}
			contentType := c.Writer.Header().Get("Content-Type")
			if contentType == "" {
				contentType = "application/json"
			}
			payload, err := json.Marshal(cachedHTTPResponse{
				ContentType: contentType,
				Body:        w.body.String(),
			})
			if err == nil {
				rdb.Set(ctx, cacheKey, string(payload), 10*time.Second)
			}
		}
	}
}
