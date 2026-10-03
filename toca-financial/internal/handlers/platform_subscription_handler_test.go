package handlers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	ps "github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/require"
)

type webhookFailingRepo struct {
	ps.Repository
	failure error
}

func (r webhookFailingRepo) ResolveTenant(context.Context, string, string, string) (string, error) {
	return "", r.failure
}
func TestPlatformSubscriptionWebhookAuthenticationAndRetry(t *testing.T) {
	gin.SetMode(gin.TestMode)
	raw := `{"id":"log_test","event":"subscription.cancelled","apiVersion":2,"devMode":true,"data":{"subscription":{"id":"subs_test","updatedAt":"2026-10-03T18:00:00Z"}}}`
	mac := hmac.New(sha256.New, []byte(abacatePublicKey))
	_, _ = mac.Write([]byte(raw))
	signature := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	for _, test := range []struct {
		name, body, secret, sig, ip string
		failure                     error
		status                      int
	}{
		{name: "missing secret", body: raw, sig: signature, status: 401},
		{name: "wrong signature", body: raw, secret: "test-secret", sig: "fake", status: 401},
		{name: "tampered body", body: strings.Replace(raw, "subs_test", "subs_other", 1), secret: "test-secret", sig: signature, status: 401},
		{name: "wrong IP", body: raw, secret: "test-secret", sig: signature, ip: "203.0.113.1", status: 403},
		{name: "database outage retries", body: raw, secret: "test-secret", sig: signature, failure: errors.New("database outage"), status: 503},
		{name: "foreign product acknowledged", body: raw, secret: "test-secret", sig: signature, failure: ps.ErrNotFound, status: 200},
		{name: "conflicting event stays retryable", body: raw, secret: "test-secret", sig: signature, failure: ps.ErrConflict, status: 503},
	} {
		t.Run(test.name, func(t *testing.T) {
			h := &PlatformSubscriptionHandler{Service: &service.PlatformSubscriptionService{Repo: webhookFailingRepo{failure: test.failure}, Enabled: true, DevMode: true}, Secret: "test-secret"}
			if test.ip != "" {
				h.AllowedIPs = []string{"192.0.2.0/24"}
			}
			r := gin.New()
			_ = r.SetTrustedProxies(nil)
			r.POST("/webhooks/abacatepay", h.Webhook)
			req := httptest.NewRequest(http.MethodPost, "/webhooks/abacatepay?webhookSecret="+test.secret, strings.NewReader(test.body))
			req.Header.Set("X-Webhook-Signature", test.sig)
			if test.ip != "" {
				req.RemoteAddr = test.ip + ":1234"
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			require.Equal(t, test.status, w.Code)
			require.NotContains(t, w.Body.String(), "test-secret")
		})
	}
}
func TestPlatformSubscriptionHandlersRequireTenantContext(t *testing.T) {
	h := &PlatformSubscriptionHandler{}
	r := gin.New()
	r.GET("/", h.Get)
	r.POST("/checkout", h.Select)
	r.POST("/cancel", h.Cancel)
	for _, request := range []struct{ method, path string }{{"GET", "/"}, {"POST", "/checkout"}, {"POST", "/cancel"}} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(request.method, request.path, strings.NewReader(`{"tier":"pro","cycle":"MONTHLY","tenant_id":"victim"}`)))
		require.Equal(t, 403, w.Code)
	}
}
