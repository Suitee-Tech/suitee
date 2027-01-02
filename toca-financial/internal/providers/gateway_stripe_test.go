package providers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// ── CreatePaymentLink ────────────────────────────────────────────────────────

func TestStripeGateway_CreatePaymentLink_success(t *testing.T) {
	expiresAt := time.Now().UTC().Add(24 * time.Hour).Unix()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/checkout/sessions" {
			t.Errorf("unexpected path: %s", r.URL.Path)
		}
		auth := r.Header.Get("Authorization")
		if auth != "Bearer sk_test_abc" {
			t.Errorf("unexpected Authorization: %s", auth)
		}
		ct := r.Header.Get("Content-Type")
		if ct != "application/x-www-form-urlencoded" {
			t.Errorf("unexpected Content-Type: %s", ct)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]any{
			"id":         "cs_test_session123",
			"url":        "https://checkout.stripe.com/pay/cs_test_session123",
			"expires_at": expiresAt,
		})
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{
		Provider:   "stripe",
		APIKey:     "sk_test_abc",
		BaseURL:    srv.URL,
		SuccessURL: "https://app.example.com/success",
		CancelURL:  "https://app.example.com/cancel",
	})
	in := PaymentLinkInput{
		TenantID:      "tenant-1",
		ChargeID:      "charge-stripe-1",
		AmountCents:   29900,
		CustomerEmail: "user@example.com",
		DueDate:       time.Now().Add(72 * time.Hour),
	}
	link, err := gw.CreatePaymentLink(t.Context(), in)
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.URL == "" {
		t.Fatal("URL should not be empty")
	}
	if link.ExternalID != "cs_test_session123" {
		t.Fatalf("ExternalID = %q, want cs_test_session123", link.ExternalID)
	}
	if link.Provider != "stripe" {
		t.Fatalf("Provider = %q, want stripe", link.Provider)
	}
	if link.ExpiresAt.IsZero() {
		t.Fatal("ExpiresAt should not be zero")
	}
}

func TestStripeGateway_CreatePaymentLink_serverError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		fmt.Fprintln(w, `{"error":{"type":"invalid_request_error","message":"No such customer"}}`)
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{
		Provider: "stripe",
		APIKey:   "sk_test_bad",
		BaseURL:  srv.URL,
	})
	_, err := gw.CreatePaymentLink(t.Context(), PaymentLinkInput{
		TenantID:    "tenant-1",
		ChargeID:    "charge-bad",
		AmountCents: 100,
		DueDate:     time.Now().Add(24 * time.Hour),
	})
	if err == nil {
		t.Fatal("expected error for 400 response, got nil")
	}
	if !errors.Is(err, ErrPaymentProviderRejected) {
		t.Fatalf("err should wrap ErrPaymentProviderRejected, got: %v", err)
	}
}

func TestStripeGateway_CreatePaymentLink_missing_url(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		// Valid JSON but missing "url" field.
		json.NewEncoder(w).Encode(map[string]any{
			"id": "cs_test_nurl",
		})
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{
		Provider: "stripe",
		APIKey:   "k",
		BaseURL:  srv.URL,
	})
	_, err := gw.CreatePaymentLink(t.Context(), PaymentLinkInput{
		TenantID:    "t",
		ChargeID:    "c",
		AmountCents: 100,
		DueDate:     time.Now().Add(24 * time.Hour),
	})
	if !errors.Is(err, ErrPaymentProviderUnavailable) {
		t.Fatalf("expected ErrPaymentProviderUnavailable for missing url, got: %v", err)
	}
}

// ── ParseWebhookEvent ────────────────────────────────────────────────────────

func TestStripeGateway_ParseWebhookEvent_payment_intent_succeeded(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	created := time.Now().UTC().Add(-2 * time.Minute).Unix()
	body, _ := json.Marshal(map[string]any{
		"type": "payment_intent.succeeded",
		"data": map[string]any{
			"object": map[string]any{
				"id":              "pi_abc123",
				"amount_received": int64(29900),
				"created":         created,
				"metadata": map[string]string{
					"charge_id": "charge-stripe-1",
					"tenant_id": "tenant-1",
				},
			},
		},
	})

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.ChargeID != "charge-stripe-1" {
		t.Fatalf("ChargeID = %q, want charge-stripe-1", ev.ChargeID)
	}
	if ev.EventType != GatewayEventPaymentConfirmed {
		t.Fatalf("EventType = %q, want %q", ev.EventType, GatewayEventPaymentConfirmed)
	}
	if ev.ExternalID != "pi_abc123" {
		t.Fatalf("ExternalID = %q, want pi_abc123", ev.ExternalID)
	}
	if ev.AmountCents != 29900 {
		t.Fatalf("AmountCents = %d, want 29900", ev.AmountCents)
	}
	if ev.Provider != "stripe" {
		t.Fatalf("Provider = %q, want stripe", ev.Provider)
	}
}

func TestStripeGateway_ParseWebhookEvent_checkout_session_completed(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"type": "checkout.session.completed",
		"data": map[string]any{
			"object": map[string]any{
				"id":             "cs_completed_xyz",
				"amount_total":   int64(10000),
				"payment_status": "paid",
				"created":        time.Now().Unix(),
				"metadata": map[string]string{
					"charge_id": "charge-checkout-1",
				},
			},
		},
	})

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.EventType != GatewayEventPaymentConfirmed {
		t.Fatalf("EventType = %q, want confirmed", ev.EventType)
	}
	if ev.AmountCents != 10000 {
		t.Fatalf("AmountCents = %d, want 10000 (from amount_total fallback)", ev.AmountCents)
	}
}

func TestStripeGateway_ParseWebhookEvent_payment_failed(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"type": "payment_intent.payment_failed",
		"data": map[string]any{
			"object": map[string]any{
				"id":      "pi_failed",
				"created": time.Now().Unix(),
				"metadata": map[string]string{
					"charge_id": "charge-fail",
				},
			},
		},
	})

	ev, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if ev.EventType != GatewayEventPaymentFailed {
		t.Fatalf("EventType = %q, want failed", ev.EventType)
	}
}

func TestStripeGateway_ParseWebhookEvent_missing_charge_id(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"type": "payment_intent.succeeded",
		"data": map[string]any{
			"object": map[string]any{
				"id":       "pi_nometadata",
				"metadata": map[string]string{},
			},
		},
	})

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayChargeNotFound) {
		t.Fatalf("expected ErrGatewayChargeNotFound, got: %v", err)
	}
}

func TestStripeGateway_ParseWebhookEvent_unknown_type(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	body, _ := json.Marshal(map[string]any{
		"type": "customer.subscription.created",
		"data": map[string]any{
			"object": map[string]any{
				"id": "sub_xyz",
				"metadata": map[string]string{
					"charge_id": "charge-1",
				},
			},
		},
	})

	_, err := gw.ParseWebhookEvent(body)
	if !errors.Is(err, ErrGatewayEventNotRecognized) {
		t.Fatalf("expected ErrGatewayEventNotRecognized, got: %v", err)
	}
}

// ── VerifyWebhookSignature ───────────────────────────────────────────────────

func TestStripeGateway_VerifyWebhookSignature_valid(t *testing.T) {
	secret := "whsec_testsecret"
	gw := NewStripeGateway(GatewayConfig{
		Provider:      "stripe",
		APIKey:        "k",
		WebhookSecret: secret,
	})
	body := []byte(`{"type":"payment_intent.succeeded"}`)
	ts := fmt.Sprintf("%d", time.Now().Unix())
	payload := append([]byte(ts+"."), body...)
	v1 := hmacSHA256HexTest([]byte(secret), payload)
	sig := fmt.Sprintf("t=%s,v1=%s", ts, v1)

	hdr := http.Header{}
	hdr.Set("Stripe-Signature", sig)

	if err := gw.VerifyWebhookSignature(hdr, body); err != nil {
		t.Fatalf("valid stripe signature should return nil, got: %v", err)
	}
}

func TestStripeGateway_VerifyWebhookSignature_invalid_hmac(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{
		Provider:      "stripe",
		APIKey:        "k",
		WebhookSecret: "whsec_correct",
	})
	body := []byte(`{"type":"payment_intent.succeeded"}`)
	ts := fmt.Sprintf("%d", time.Now().Unix())

	hdr := http.Header{}
	hdr.Set("Stripe-Signature", fmt.Sprintf("t=%s,v1=baddeadbeef00000", ts))

	err := gw.VerifyWebhookSignature(hdr, body)
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected ErrGatewaySignatureInvalid, got: %v", err)
	}
}

func TestStripeGateway_VerifyWebhookSignature_missing_header(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{
		Provider:      "stripe",
		APIKey:        "k",
		WebhookSecret: "whsec_correct",
	})

	err := gw.VerifyWebhookSignature(http.Header{}, []byte(`{}`))
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected ErrGatewaySignatureInvalid for missing Stripe-Signature, got: %v", err)
	}
}

func TestStripeGateway_VerifyWebhookSignature_empty_secret_rejects_fail_closed(t *testing.T) {
	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", APIKey: "k"})
	err := gw.VerifyWebhookSignature(http.Header{}, []byte(`{}`))
	if !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("empty secret must fail closed with ErrGatewaySignatureInvalid, got: %v", err)
	}
}

func TestStripeGateway_VerifyWebhookSignature_rejects_expired_and_future_timestamps(t *testing.T) {
	secret := "whsec_replaytest"
	gw := NewStripeGateway(GatewayConfig{
		Provider:      "stripe",
		APIKey:        "k",
		WebhookSecret: secret,
	})
	body := []byte(`{"type":"payment_intent.succeeded"}`)

	for _, offset := range []time.Duration{-10 * time.Minute, 10 * time.Minute} {
		ts := fmt.Sprintf("%d", time.Now().Add(offset).Unix())
		v1 := hmacSHA256HexTest([]byte(secret), append([]byte(ts+"."), body...))
		hdr := http.Header{}
		hdr.Set("Stripe-Signature", fmt.Sprintf("t=%s,v1=%s", ts, v1))
		if err := gw.VerifyWebhookSignature(hdr, body); !errors.Is(err, ErrGatewaySignatureInvalid) {
			t.Fatalf("offset %s: expected ErrGatewaySignatureInvalid, got %v", offset, err)
		}
	}
}

func TestStripeGateway_VerifyWebhookSignature_supports_rotated_v1_signatures(t *testing.T) {
	secret := "whsec_current"
	gw := NewStripeGateway(GatewayConfig{
		Provider:      "stripe",
		APIKey:        "k",
		WebhookSecret: secret,
	})
	body := []byte(`{"type":"payment_intent.succeeded"}`)
	ts := fmt.Sprintf("%d", time.Now().Unix())
	validV1 := hmacSHA256HexTest([]byte(secret), append([]byte(ts+"."), body...))
	hdr := http.Header{}
	hdr.Set("Stripe-Signature", fmt.Sprintf("t=%s,v1=%s,v1=deadbeef", ts, validV1))
	if err := gw.VerifyWebhookSignature(hdr, body); err != nil {
		t.Fatalf("expected valid signature alongside rotated v1 to succeed, got %v", err)
	}
}
