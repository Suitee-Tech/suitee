package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/gateway/internal/services/proxy"
)

func TestMaxRequestBodyMiddleware_RejectsOversizedPayload(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(maxRequestBodyMiddleware(64))
	r.POST("/upload", func(c *gin.Context) {
		buf := make([]byte, 128)
		_, err := c.Request.Body.Read(buf)
		if err != nil {
			c.Status(http.StatusRequestEntityTooLarge)
			return
		}
		c.Status(http.StatusOK)
	})

	req := httptest.NewRequest(http.MethodPost, "/upload", bytes.NewBufferString(strings.Repeat("a", 80)))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized request status = %d, want 413", w.Code)
	}
}

func TestPublicEngine_HealthWithQueryDoesNotCrashLogger(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := buildPublicEngine(testConfig(), proxy.New(), nil)

	req := httptest.NewRequest(http.MethodGet, "/health?token=secret-jwt-should-not-crash", nil)
	w := httptest.NewRecorder()
	engine.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
}
