package middleware

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestDiagnosticsRateLimitDoesNotUseTenantHeader(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(NewIPRateLimiter().Middleware())
	r.POST("/api/v1/client-errors", func(c *gin.Context) { c.Status(http.StatusAccepted) })
	for i := 0; i < 21; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/client-errors", nil)
		req.RemoteAddr = "192.0.2.1:1234"
		req.Header.Set("X-Tenant-Id", fmt.Sprintf("untrusted-%d", i))
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		want := http.StatusAccepted
		if i == 20 {
			want = http.StatusTooManyRequests
		}
		if w.Code != want {
			t.Fatalf("request %d: status %d, want %d", i, w.Code, want)
		}
	}
}
