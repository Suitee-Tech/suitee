package providers

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// newAsaasGateway builds an AsaasGateway that points at the given fake server URL.
func newAsaasGateway(baseURL, apiKey, webhookSecret string) *AsaasGateway {
	return NewAsaasGateway(GatewayConfig{
		Provider:      "asaas",
		APIKey:        apiKey,
		WebhookSecret: webhookSecret,
		BaseURL:       baseURL,
	})
}

// ── CreatePaymentLink ────────────────────────────────────────────────────────

func TestAsaasGateway_CreatePaymentLink_success(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/payments" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		if r.Header.Get("access_token") == "" {
			t.Error("missing access_token header")
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]any{
			"id":         "pay_123",
			"invoiceUrl": "https://sandbox.asaas.com/pay/123",
			"dueDate":    "2026-12-01",
		})
	}))
	defer srv.Close()

	gw := newAsaasGateway(srv.URL, "test-key", "")
	in := PaymentLinkInput{
		TenantID:      "tenant-1",
		ChargeID:      "charge-abc",
		AmountCents:   15000,
		CustomerEmail: "user@example.com",
		DueDate:       time.Now().Add(72 * time.Hour),
	}
	link, err := gw.CreatePaymentLink(t.Context(), in)
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.URL == "" {
		t.Fatal("PaymentLink.URL should not be empty")
	}
	if link.ExternalID != "pay_123" {
		t.Fatalf("ExternalID = %q, want %q", link.ExternalID, "pay_123")
	}
	if link.Provider != "asaas" {
		t.Fatalf("Provider = %q, want %q", link.Provider, "asaas")
	}
}

func TestAsaasGateway_CreatePaymentLink_serverError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]any{
			"errors": []map[string]string{
				{"description": "Customer not found"},
			},
		})
	}))
	defer srv.Close()

	gw := newAsaasGateway(srv.URL, "test-key", "")
	_, err := gw.CreatePaymentLink(t.Context(), PaymentLinkInput{
		TenantID:    "tenant-1",
		ChargeID:    "charge-bad",
		AmountCents: 1000,
		DueDate:     time.Now().Add(24 * time.Hour),
	})
	if err == nil {
		t.Fatal("expected error on 400 response, got nil")
	}
	if !errors.Is(err, ErrPaymentProviderRejected) {
		t.Fatalf("err should wrap ErrPaymentProviderRejected, got: %v", err)
	}
}

// ── ParseWebhookEvent ────────────────────────────────────────────────────────

func TestAsaasGateway_ParseWebhookEvent_payment_received(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k"})
	body := []byte(`{"event":"PAYMENT_RECEIVED","payment":{"id":"pay_123","value":150.00,"externalReference":"charge-abc"}}`)

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.ChargeID != "charge-abc" {
		t.Fatalf("ChargeID = %q, want %q", ev.ChargeID, "charge-abc")
	}
	if ev.EventType != GatewayEventPaymentConfirmed {
		t.Fatalf("EventType = %q, want %q", ev.EventType, GatewayEventPaymentConfirmed)
	}
	if ev.ExternalID != "pay_123" {
		t.Fatalf("ExternalID = %q, want %q", ev.ExternalID, "pay_123")
	}
	if ev.AmountCents != 15000 {
		t.Fatalf("AmountCents = %d, want 15000", ev.AmountCents)
	}
	if ev.Provider != "asaas" {
		t.Fatalf("Provider = %q, want asaas", ev.Provider)
	}
}

func TestAsaasGateway_ParseWebhookEvent_payment_overdue(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k"})
	// PAYMENT_OVERDUE maps to GatewayEventPaymentPending (not Failed)
	body := []byte(`{"event":"PAYMENT_OVERDUE","payment":{"id":"pay_xyz","value":200.00,"externalReference":"charge-xyz"}}`)

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.ChargeID != "charge-xyz" {
		t.Fatalf("ChargeID = %q, want charge-xyz", ev.ChargeID)
	}
	// Asaas PAYMENT_OVERDUE → GatewayEventPaymentPending (overdue ≠ failed in Asaas)
	if ev.EventType != GatewayEventPaymentPending {
		t.Fatalf("EventType = %q, want %q", ev.EventType, GatewayEventPaymentPending)
	}
}

func TestAsaasGateway_ParseWebhookEvent_missing_externalReference(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k"})
	body := []byte(`{"event":"PAYMENT_RECEIVED","payment":{"id":"pay_123","value":50.00}}`)

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayChargeNotFound) {
		t.Fatalf("expected ErrGatewayChargeNotFound, got: %v", err)
	}
}

func TestAsaasGateway_ParseWebhookEvent_unknown_event(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k"})
	body := []byte(`{"event":"PAYMENT_SOMETHING_UNKNOWN","payment":{"id":"pay_1","externalReference":"charge-1"}}`)

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayEventNotRecognized) {
		t.Fatalf("expected ErrGatewayEventNotRecognized, got: %v", err)
	}
}

// ── VerifyWebhookSignature ───────────────────────────────────────────────────

func TestAsaasGateway_VerifyWebhookSignature_valid(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{
		Provider:      "asaas",
		APIKey:        "k",
		WebhookSecret: "mysecret",
	})
	hdr := http.Header{}
	hdr.Set("asaas-access-token", "mysecret")

	if err := gw.VerifyWebhookSignature(hdr, []byte(`{}`)); err != nil {
		t.Fatalf("VerifyWebhookSignature with correct token should return nil, got: %v", err)
	}
}

func TestAsaasGateway_VerifyWebhookSignature_invalid(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{
		Provider:      "asaas",
		APIKey:        "k",
		WebhookSecret: "mysecret",
	})
	hdr := http.Header{}
	hdr.Set("asaas-access-token", "wrongtoken")

	err := gw.VerifyWebhookSignature(hdr, []byte(`{}`))
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected ErrGatewaySignatureInvalid, got: %v", err)
	}
}

func TestAsaasGateway_VerifyWebhookSignature_empty_secret_rejects_fail_closed(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k"})
	err := gw.VerifyWebhookSignature(http.Header{}, []byte(`{}`))
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("empty webhook secret must fail closed with ErrGatewaySignatureInvalid, got: %v", err)
	}
}

func TestAsaasGateway_ParseWebhookEvent_RoundsCentsWithoutFloatTruncation(t *testing.T) {
	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", APIKey: "k", WebhookSecret: "s"})
	evt, err := gw.ParseWebhookEvent([]byte(`{"event":"PAYMENT_RECEIVED","payment":{"id":"pay_1","externalReference":"chg_1","value":19.99,"confirmedDate":"2026-12-08"}}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.AmountCents != 1999 {
		t.Fatalf("expected AmountCents=1999 (not truncated 1998), got %d", evt.AmountCents)
	}
}
