package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/auth"
)

func testCookieAuthHandler() *AuthHandler {
	cfg := &app.Config{}
	cfg.AppEnv = "development"
	cfg.JWT.RefreshTokenExpiration = time.Hour
	return &AuthHandler{config: cfg}
}

func TestRespondWithTokens_OmitsRefreshTokenEvenWithLegacyHeader(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	c.Request.Header.Set("X-Auth-Version", "legacy")

	h := testCookieAuthHandler()
	h.respondWithTokens(c, "ok", &auth.TokenPair{
		AccessToken:  "access-xyz",
		RefreshToken: "refresh-secret-xyz",
	}, http.StatusOK, true)

	var body struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if body.Data["access_token"] != "access-xyz" {
		t.Fatalf("expected access_token in body, got %v", body.Data)
	}
	if _, exists := body.Data["refresh_token"]; exists {
		t.Fatalf("refresh_token must never be returned in JSON body")
	}
	foundCookie := false
	for _, ck := range w.Result().Cookies() {
		if ck.Name == portalRefreshTokenCookieName && ck.Value == "refresh-secret-xyz" && ck.HttpOnly {
			foundCookie = true
		}
	}
	if !foundCookie {
		t.Fatalf("expected HttpOnly portal_refresh_token cookie")
	}
}

func TestGetRefreshToken_IgnoresJSONBody(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(
		http.MethodPost,
		"/api/v1/auth/portal/refresh",
		bytes.NewBufferString(`{"refresh_token":"body-token"}`),
	)
	c.Request.Header.Set("Content-Type", "application/json")

	tok, ok := getRefreshToken(c, true)
	if !ok || tok != "" {
		t.Fatalf("expected empty cookie-only refresh token, got tok=%q ok=%v", tok, ok)
	}
}

func TestSwitchContext_RejectsClienteAndBodyRefreshToken(t *testing.T) {
	gin.SetMode(gin.TestMode)
	h := testCookieAuthHandler()

	t.Run("rejects cliente functional_role", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(
			http.MethodPost,
			"/api/v1/auth/switch-context",
			bytes.NewBufferString(`{"company_id":"comp-1","refresh_token":"body-token"}`),
		)
		c.Request.Header.Set("Content-Type", "application/json")
		c.Set("user_id", "user-1")
		c.Set("functional_role", "cliente")
		h.SwitchContext(c)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for cliente, got %d body=%s", w.Code, w.Body.String())
		}
	})

	t.Run("rejects missing cookie even with body refresh_token", func(t *testing.T) {
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Request = httptest.NewRequest(
			http.MethodPost,
			"/api/v1/auth/switch-context",
			bytes.NewBufferString(`{"company_id":"comp-1","refresh_token":"body-token"}`),
		)
		c.Request.Header.Set("Content-Type", "application/json")
		c.Set("user_id", "user-1")
		c.Set("functional_role", "admin")
		h.SwitchContext(c)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("expected 401 without cookie, got %d body=%s", w.Code, w.Body.String())
		}
	})
}
