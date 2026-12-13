package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestIPRateLimiter_AllowsUnderLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	limiter := NewIPRateLimiter(5, time.Minute)

	router := gin.New()
	router.Use(limiter.Middleware())
	router.GET("/test", func(c *gin.Context) { c.Status(http.StatusOK) })

	for i := 0; i < 5; i++ {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		req.RemoteAddr = "1.2.3.4:1234"
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Errorf("request %d: got %d, want 200", i+1, w.Code)
		}
	}
}

func TestIPRateLimiter_BlocksOverLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)
	limiter := NewIPRateLimiter(3, time.Minute)

	router := gin.New()
	router.Use(limiter.Middleware())
	router.POST("/webhook", func(c *gin.Context) { c.Status(http.StatusOK) })

	// 3 permitidas
	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodPost, "/webhook", nil)
		req.RemoteAddr = "10.0.0.1:9999"
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Errorf("request %d: got %d, want 200", i+1, w.Code)
		}
	}

	// 4ª deve ser bloqueada
	req := httptest.NewRequest(http.MethodPost, "/webhook", nil)
	req.RemoteAddr = "10.0.0.1:9999"
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusTooManyRequests {
		t.Errorf("4th request: got %d, want 429", w.Code)
	}
	if w.Header().Get("Retry-After") == "" {
		t.Error("missing Retry-After header")
	}
}

func TestIPRateLimiter_DifferentIPsIndependent(t *testing.T) {
	gin.SetMode(gin.TestMode)
	limiter := NewIPRateLimiter(2, time.Minute)

	router := gin.New()
	router.Use(limiter.Middleware())
	router.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	ips := []string{"1.1.1.1:1", "2.2.2.2:1", "3.3.3.3:1"}
	for _, ip := range ips {
		for i := 0; i < 2; i++ {
			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.RemoteAddr = ip
			w := httptest.NewRecorder()
			router.ServeHTTP(w, req)
			if w.Code != http.StatusOK {
				t.Errorf("IP %s request %d: got %d, want 200", ip, i+1, w.Code)
			}
		}
	}
}

func TestIPRateLimiter_WindowReset(t *testing.T) {
	gin.SetMode(gin.TestMode)
	// Janela muito curta para testar reset
	limiter := NewIPRateLimiter(2, 50*time.Millisecond)

	router := gin.New()
	router.Use(limiter.Middleware())
	router.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	sendReq := func() int {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.RemoteAddr = "5.5.5.5:1"
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code
	}

	// Esgotar janela
	sendReq()
	sendReq()
	if code := sendReq(); code != http.StatusTooManyRequests {
		t.Errorf("after limit: got %d, want 429", code)
	}

	// Aguardar reset de janela
	time.Sleep(60 * time.Millisecond)

	// Nova janela: deve permitir novamente
	if code := sendReq(); code != http.StatusOK {
		t.Errorf("after window reset: got %d, want 200", code)
	}
}

func TestRateLimitMiddleware_EnforcesSustainedRPSAndBurst(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.Use(RateLimitMiddleware(20, 3))
	router.GET("/", func(c *gin.Context) { c.Status(http.StatusOK) })

	sendReq := func() int {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		req.RemoteAddr = "6.6.6.6:1234"
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w.Code
	}

	for i := 0; i < 3; i++ {
		if code := sendReq(); code != http.StatusOK {
			t.Fatalf("burst request %d got %d, want 200", i+1, code)
		}
	}
	if code := sendReq(); code != http.StatusTooManyRequests {
		t.Fatalf("exceeded burst got %d, want 429", code)
	}

	time.Sleep(65 * time.Millisecond) // 20 rps => ~1.3 tokens refilled
	if code := sendReq(); code != http.StatusOK {
		t.Fatalf("after token refill got %d, want 200", code)
	}
	if code := sendReq(); code != http.StatusTooManyRequests {
		t.Fatalf("only 1 token should have refilled; got %d, want 429", code)
	}
}
