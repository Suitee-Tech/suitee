package providers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestStripeGateway_CreatePaymentLink_ExpiresAtZeroFallsBackTo24Hours(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/checkout/sessions" {
			t.Fatalf("unexpected path %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":         "cs_test_0",
			"url":        "https://checkout.stripe.com/pay/cs_test_0",
			"expires_at": 0,
		})
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{
		APIKey:     "sk_test_123",
		BaseURL:    srv.URL,
		SuccessURL: "https://example.com/ok",
		CancelURL:  "https://example.com/cancel",
	})
	before := time.Now().UTC()
	link, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{
		ChargeID:    "chg-1",
		TenantID:    "tenant-1",
		AmountCents: 12500,
	})
	if err != nil {
		t.Fatalf("CreatePaymentLink() error = %v", err)
	}
	if link.ExpiresAt.Before(before.Add(23 * time.Hour)) {
		t.Fatalf("ExpiresAt = %s, want ~24h from now (not 1970 epoch)", link.ExpiresAt)
	}
}

func TestStripeGateway_CreatePaymentLink_PreservesNonZeroExpiresAt(t *testing.T) {
	wantUnix := int64(1800000000)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":         "cs_test_1",
			"url":        "https://checkout.stripe.com/pay/cs_test_1",
			"expires_at": wantUnix,
		})
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{APIKey: "sk_test_123", BaseURL: srv.URL})
	link, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{ChargeID: "chg-2", TenantID: "tenant-1", AmountCents: 5000})
	if err != nil {
		t.Fatalf("CreatePaymentLink() error = %v", err)
	}
	if !link.ExpiresAt.Equal(time.Unix(wantUnix, 0).UTC()) {
		t.Fatalf("ExpiresAt = %s, want %s", link.ExpiresAt, time.Unix(wantUnix, 0).UTC())
	}
}
