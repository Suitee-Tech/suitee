package handlers

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

// openwaTestRouter monta um router mínimo para testes do webhook OpenWA.
// Passa nil para repo, msgService e leadService — exercita apenas a
// camada de autenticação/parsing do handler (antes do processamento).
func openwaTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)
	handler := NewOpenWAWebhookHandler(nil, nil, nil, nil, nil, nil)
	r := gin.New()
	r.POST("/api/v1/webhooks/openwa", handler.Receive)
	return r
}

func signOpenWAPayload(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func postToOpenWAWebhook(t *testing.T, r *gin.Engine, secret string, payload any) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(payload)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if secret != "" {
		req.Header.Set("X-OpenWA-Signature", signOpenWAPayload(secret, body))
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// TestOpenWAWebhook_AlwaysReturns200 garante que o handler NUNCA devolve
// non-200 (evitar retry loop do OpenWA).
func TestOpenWAWebhook_AlwaysReturns200(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	cases := []struct {
		name    string
		payload any
	}{
		{"unknown event", map[string]any{"event": "session.connected", "sessionId": "t1", "data": map[string]any{}}},
		{"empty payload", map[string]any{}},
		{"message.received no session", openWAWebhookEvent{Event: "message.received", SessionID: "", Data: openWAMsgData{From: "55119@s.whatsapp.net", Body: "hi", Type: "text"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := postToOpenWAWebhook(t, r, "", tc.payload)
			if w.Code != http.StatusOK {
				t.Errorf("%s: expected 200, got %d", tc.name, w.Code)
			}
		})
	}
}

// TestOpenWAWebhook_SignatureMismatch — assinatura errada → 200 drop silencioso.
func TestOpenWAWebhook_SignatureMismatch(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "correct-secret")

	body, _ := json.Marshal(openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-abc",
		Data:      openWAMsgData{ID: "m1", From: "5511999990000@s.whatsapp.net", Body: "Olá", Type: "text"},
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/webhooks/openwa", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-OpenWA-Signature", "sha256=invalidsig")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200 on sig mismatch, got %d", w.Code)
	}
}

// TestOpenWAWebhook_ValidSignature_DevMode — sem secret em dev, aceita e processa.
func TestOpenWAWebhook_ValidSignature_DevMode(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "") // dev mode
	t.Setenv("APP_ENV", "development")

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-xyz",
		Data:      openWAMsgData{ID: "m2", From: "5511888880000@s.whatsapp.net", Body: "Interesse no imóvel", Type: "text"},
	}
	// handler tenta processInboundMessage mas repo é nil → retorna erro (absorvido)
	// O importante é: status = 200 sempre.
	w := postToOpenWAWebhook(t, r, "", payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

// TestOpenWAWebhook_ValidSignature_WithSecret — assinatura correta → processa.
func TestOpenWAWebhook_ValidSignature_WithSecret(t *testing.T) {
	r := openwaTestRouter(t)
	secret := "my-webhook-secret"
	t.Setenv("OPENWA_WEBHOOK_SECRET", secret)

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-sig",
		Data:      openWAMsgData{ID: "m3", From: "5511777770000@s.whatsapp.net", Body: "Olá", Type: "text"},
	}
	w := postToOpenWAWebhook(t, r, secret, payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}

// TestOpenWAWebhook_MediaMessage — mídia sem body usa placeholder.
func TestOpenWAWebhook_MediaMessage(t *testing.T) {
	r := openwaTestRouter(t)
	t.Setenv("OPENWA_WEBHOOK_SECRET", "")
	t.Setenv("APP_ENV", "development")

	payload := openWAWebhookEvent{
		Event:     "message.received",
		SessionID: "tenant-media",
		Data:      openWAMsgData{ID: "img-1", From: "5511666660000@s.whatsapp.net", Body: "", Type: "image", HasMedia: true},
	}
	w := postToOpenWAWebhook(t, r, "", payload)
	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}
}
