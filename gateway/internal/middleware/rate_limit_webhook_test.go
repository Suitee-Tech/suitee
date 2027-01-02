package middleware

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestIPRateLimiter_PaymentWebhook_Limit300AndNoKeyBypass(t *testing.T) {
	gin.SetMode(gin.TestMode)
	lim := NewIPRateLimiter()
	r := gin.New()
	r.Use(lim.Middleware())
	r.POST("/webhooks/payment/:key", func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	for i := 0; i < 300; i++ {
		// Rotating webhook_key must NOT grant a fresh bucket (A16).
		req := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/webhooks/payment/whk_key_%d", i), nil)
		req.RemoteAddr = "198.51.100.10:12345"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("request %d expected 200, got %d", i+1, w.Code)
		}
	}

	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment/whk_key_301", nil)
	req.RemoteAddr = "198.51.100.10:12345"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusTooManyRequests {
		t.Fatalf("301st webhook request expected 429, got %d (%s)", w.Code, w.Body.String())
	}

	// Distinct IP remains unaffected.
	reqOther := httptest.NewRequest(http.MethodPost, "/webhooks/payment/whk_valid", nil)
	reqOther.RemoteAddr = "198.51.100.20:12345"
	wOther := httptest.NewRecorder()
	r.ServeHTTP(wOther, reqOther)
	if wOther.Code != http.StatusOK {
		t.Fatalf("distinct IP expected 200, got %d", wOther.Code)
	}
}

func TestIPRateLimiter_PaymentWebhook_404AntiEnumeration(t *testing.T) {
	gin.SetMode(gin.TestMode)
	lim := NewIPRateLimiter()
	r := gin.New()
	r.Use(lim.Middleware())
	r.POST("/webhooks/payment/:key", func(c *gin.Context) {
		if c.Param("key") == "valid" {
			c.Status(http.StatusOK)
			return
		}
		c.Status(http.StatusNotFound)
	})

	for i := 0; i < 60; i++ {
		req := httptest.NewRequest(http.MethodPost, fmt.Sprintf("/webhooks/payment/bad_%d", i), nil)
		req.RemoteAddr = "203.0.113.55:443"
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusNotFound {
			t.Fatalf("404 probe %d expected 404, got %d", i+1, w.Code)
		}
	}

	// 61st request from scanner IP is blocked even for a valid key.
	reqBlocked := httptest.NewRequest(http.MethodPost, "/webhooks/payment/valid", nil)
	reqBlocked.RemoteAddr = "203.0.113.55:443"
	wBlocked := httptest.NewRecorder()
	r.ServeHTTP(wBlocked, reqBlocked)
	if wBlocked.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 after 60 webhook 404s, got %d (%s)", wBlocked.Code, wBlocked.Body.String())
	}

	// Innocent IP calling valid key still succeeds.
	reqOK := httptest.NewRequest(http.MethodPost, "/webhooks/payment/valid", nil)
	reqOK.RemoteAddr = "203.0.113.99:443"
	wOK := httptest.NewRecorder()
	r.ServeHTTP(wOK, reqOK)
	if wOK.Code != http.StatusOK {
		t.Fatalf("innocent IP expected 200, got %d", wOK.Code)
	}
}
