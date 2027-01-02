package providers

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// hmacSHA256HexTest computes HMAC-SHA256 hex for constructing valid test signatures.
func hmacSHA256HexTest(secret, payload []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

// ── CreatePaymentLink ────────────────────────────────────────────────────────

func TestAbacatePayGateway_CreatePaymentLink_success(t *testing.T) {
	expiresAt := time.Now().UTC().Add(72 * time.Hour).Format(time.RFC3339)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/billing/create" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		auth := r.Header.Get("Authorization")
		if auth != "Bearer test-api-key" {
			t.Errorf("unexpected Authorization: %s", auth)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"id":        "billing_abc123",
				"url":       "https://pay.abacatepay.com/abc123",
				"expiresAt": expiresAt,
			},
		})
	}))
	defer srv.Close()

	gw := NewAbacatePayGateway(GatewayConfig{
		Provider: "abacatepay",
		APIKey:   "test-api-key",
		BaseURL:  srv.URL,
	})
	in := PaymentLinkInput{
		TenantID:      "tenant-1",
		ChargeID:      "charge-123",
		AmountCents:   5000,
		CustomerEmail: "user@example.com",
		CustomerName:  "João Silva",
		DueDate:       time.Now().Add(48 * time.Hour),
	}
	link, err := gw.CreatePaymentLink(t.Context(), in)
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.URL != "https://pay.abacatepay.com/abc123" {
		t.Fatalf("URL = %q, want pay URL", link.URL)
	}
	if link.ExternalID != "billing_abc123" {
		t.Fatalf("ExternalID = %q, want billing_abc123", link.ExternalID)
	}
	if link.Provider != "abacatepay" {
		t.Fatalf("Provider = %q, want abacatepay", link.Provider)
	}
	if link.ExpiresAt.IsZero() {
		t.Fatal("ExpiresAt should not be zero")
	}
}

func TestAbacatePayGateway_CreatePaymentLink_serverError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnprocessableEntity)
		fmt.Fprintln(w, `{"error":"invalid_amount","message":"Amount must be positive"}`)
	}))
	defer srv.Close()

	gw := NewAbacatePayGateway(GatewayConfig{
		Provider: "abacatepay",
		APIKey:   "k",
		BaseURL:  srv.URL,
	})
	_, err := gw.CreatePaymentLink(t.Context(), PaymentLinkInput{
		TenantID:    "tenant-1",
		ChargeID:    "charge-bad",
		AmountCents: -1,
		DueDate:     time.Now().Add(24 * time.Hour),
	})
	if err == nil {
		t.Fatal("expected error on 422 response, got nil")
	}
	if !errors.Is(err, ErrPaymentProviderRejected) {
		t.Fatalf("err should wrap ErrPaymentProviderRejected, got: %v", err)
	}
}

func TestAbacatePayGateway_CreatePaymentLink_malformed_response(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		// Missing "url" field — should trigger ErrPaymentProviderUnavailable.
		json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{"id": "billing_xyz"},
		})
	}))
	defer srv.Close()

	gw := NewAbacatePayGateway(GatewayConfig{
		Provider: "abacatepay",
		APIKey:   "k",
		BaseURL:  srv.URL,
	})
	_, err := gw.CreatePaymentLink(t.Context(), PaymentLinkInput{
		TenantID:    "tenant-1",
		ChargeID:    "charge-1",
		AmountCents: 1000,
		DueDate:     time.Now().Add(24 * time.Hour),
	})
	if !errors.Is(err, ErrPaymentProviderUnavailable) {
		t.Fatalf("expected ErrPaymentProviderUnavailable for missing url, got: %v", err)
	}
}

// ── ParseWebhookEvent ────────────────────────────────────────────────────────

func TestAbacatePayGateway_ParseWebhookEvent_billing_paid(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", APIKey: "k"})
	paidAt := time.Now().UTC().Add(-5 * time.Minute).Format(time.RFC3339)
	body, _ := json.Marshal(map[string]any{
		"event": "BILLING_PAID",
		"data": map[string]any{
			"id":     "billing_abc",
			"amount": int64(5000),
			"paidAt": paidAt,
			"metadata": map[string]string{
				"charge_id": "charge-123",
				"tenant_id": "tenant-1",
			},
		},
	})

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.ChargeID != "charge-123" {
		t.Fatalf("ChargeID = %q, want charge-123", ev.ChargeID)
	}
	if ev.EventType != GatewayEventPaymentConfirmed {
		t.Fatalf("EventType = %q, want %q", ev.EventType, GatewayEventPaymentConfirmed)
	}
	if ev.ExternalID != "billing_abc" {
		t.Fatalf("ExternalID = %q, want billing_abc", ev.ExternalID)
	}
	if ev.AmountCents != 5000 {
		t.Fatalf("AmountCents = %d, want 5000", ev.AmountCents)
	}
	if ev.Provider != "abacatepay" {
		t.Fatalf("Provider = %q, want abacatepay", ev.Provider)
	}
}

func TestAbacatePayGateway_ParseWebhookEvent_billing_failed(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"event": "BILLING_FAILED",
		"data": map[string]any{
			"id":     "billing_fail",
			"amount": int64(1000),
			"metadata": map[string]string{
				"charge_id": "charge-fail",
			},
		},
	})

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.EventType != GatewayEventPaymentFailed {
		t.Fatalf("EventType = %q, want %q", ev.EventType, GatewayEventPaymentFailed)
	}
}

func TestAbacatePayGateway_ParseWebhookEvent_missing_charge_id(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"event": "BILLING_PAID",
		"data": map[string]any{
			"id":       "billing_x",
			"amount":   1000,
			"metadata": map[string]string{},
		},
	})

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayChargeNotFound) {
		t.Fatalf("expected ErrGatewayChargeNotFound, got: %v", err)
	}
}

func TestAbacatePayGateway_ParseWebhookEvent_unknown_event(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"event": "BILLING_UNKNOWN_XYZ",
		"data": map[string]any{
			"id": "billing_1",
			"metadata": map[string]string{
				"charge_id": "charge-1",
			},
		},
	})

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayEventNotRecognized) {
		t.Fatalf("expected ErrGatewayEventNotRecognized, got: %v", err)
	}
}

// ── VerifyWebhookSignature ───────────────────────────────────────────────────

func TestAbacatePayGateway_VerifyWebhookSignature_valid(t *testing.T) {
	secret := "abacate-webhook-secret"
	pubKey := "abacate-fixed-public-key"
	gw := NewAbacatePayGateway(GatewayConfig{
		Provider:            "abacatepay",
		APIKey:              "k",
		WebhookSecret:       secret,
		AbacatePayPublicKey: pubKey,
	})
	body := []byte(`{"id":"log_1","event":"billing.paid"}`)
	sig := hmacSHA256Base64([]byte(pubKey), body)

	hdr := http.Header{}
	hdr.Set("X-Webhook-Secret", secret)
	hdr.Set("X-Webhook-Signature", sig)

	if err := gw.VerifyWebhookSignature(hdr, body); err != nil {
		t.Fatalf("valid secret + Base64 signature should return nil, got: %v", err)
	}

	// Hex signature must be rejected when AbacatePayPublicKey is configured.
	hdrHex := http.Header{}
	hdrHex.Set("X-Webhook-Secret", secret)
	hdrHex.Set("X-Webhook-Signature", hmacSHA256HexTest([]byte(pubKey), body))
	if err := gw.VerifyWebhookSignature(hdrHex, body); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("hex X-Webhook-Signature must be rejected, got: %v", err)
	}
}

func TestAbacatePayGateway_VerifyWebhookSignature_invalid(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{
		Provider:            "abacatepay",
		APIKey:              "k",
		WebhookSecret:       "correct-secret",
		AbacatePayPublicKey: "pub-key",
	})
	body := []byte(`{"event":"billing.paid"}`)

	hdr := http.Header{}
	hdr.Set("X-Webhook-Secret", "wrong-secret")
	hdr.Set("X-Webhook-Signature", "deadbeef")

	err := gw.VerifyWebhookSignature(hdr, body)
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected ErrGatewaySignatureInvalid, got: %v", err)
	}
}

func TestAbacatePayGateway_VerifyWebhookSignature_empty_secret_rejects_fail_closed(t *testing.T) {
	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", APIKey: "k"})
	err := gw.VerifyWebhookSignature(http.Header{}, []byte(`{}`))
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("empty secret must fail closed with ErrGatewaySignatureInvalid, got: %v", err)
	}
}
