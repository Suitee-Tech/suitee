package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestStrictAuthRateLimitCoversMFAAndPortalSecurityRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)

	strictPaths := []struct {
		method string
		path   string
	}{
		{http.MethodPost, "/api/v1/auth/2fa/verify"},
		{http.MethodPost, "/api/v1/auth/2fa/email-code"},
		{http.MethodPost, "/api/v1/auth/portal/activation/confirm"},
		{http.MethodPost, "/api/v1/auth/portal/login"},
		{http.MethodPost, "/api/v1/auth/switch-context"},
		{http.MethodPost, "/api/v1/auth/accept-invite"},
		{http.MethodPost, "/api/v1/auth/security-code/request"},
		{http.MethodPost, "/api/v1/settings/change-password"},
		{http.MethodPut, "/api/v1/settings/security-policy"},
	}

	for _, tc := range strictPaths {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			limiter := NewIPRateLimiter()
			r := gin.New()
			r.Use(limiter.Middleware())
			r.Any("/*any", func(c *gin.Context) { c.Status(http.StatusOK) })

			var lastCode int
			for i := 0; i < authRateLimit+1; i++ {
				req := httptest.NewRequest(tc.method, tc.path, nil)
				req.RemoteAddr = "198.51.100.42:12345"
				w := httptest.NewRecorder()
				r.ServeHTTP(w, req)
				lastCode = w.Code
			}
			if lastCode != http.StatusTooManyRequests {
				t.Fatalf("expected 429 after %d requests to %s %s, got %d", authRateLimit+1, tc.method, tc.path, lastCode)
			}
		})
	}

	// Leitura GET /api/v1/auth/2fa/status fica no bucket general para não competir em NAT corporativo.
	limiter := NewIPRateLimiter()
	r := gin.New()
	r.Use(limiter.Middleware())
	r.GET("/api/v1/auth/2fa/status", func(c *gin.Context) { c.Status(http.StatusOK) })
	for i := 0; i < authRateLimit+5; i++ {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/2fa/status", nil)
		req.RemoteAddr = "198.51.100.43:12345"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("GET 2fa/status unexpectedly throttled at %d: %d", i+1, w.Code)
		}
	}
}
