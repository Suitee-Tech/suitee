package providers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSafeHTTPSReceiptURL(t *testing.T) {
	cases := []struct {
		name string
		raw  string
		want string
	}{
		{"valid https", "https://asaas.com/comprovantes/pay_123", "https://asaas.com/comprovantes/pay_123"},
		{"valid https trimmed", "  https://pay.stripe.com/receipts/rcpt_1  ", "https://pay.stripe.com/receipts/rcpt_1"},
		{"reject http", "http://asaas.com/comprovantes/pay_123", ""},
		{"reject javascript", "javascript:alert(1)", ""},
		{"reject userinfo", "https://user:pass@asaas.com/receipt", ""},
		{"reject empty", "   ", ""},
		{"reject relative", "/receipts/123", ""},
		{"reject missing host", "https:///receipts/123", ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := SafeHTTPSReceiptURL(tc.raw); got != tc.want {
				t.Fatalf("SafeHTTPSReceiptURL(%q) = %q, want %q", tc.raw, got, tc.want)
			}
		})
	}
}

func TestAsaasReceiptExtractionAndFetch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/payments/pay_123" {
			t.Errorf("unexpected Asaas path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"transactionReceiptUrl": "https://asaas.com/receipt/pay_123",
			"invoiceUrl":            "https://asaas.com/i/pay_123",
		})
	}))
	defer srv.Close()

	gw := newAsaasGateway(srv.URL, "key", "secret")
	evt, err := gw.ParseWebhookEvent([]byte(`{
		"id":"evt_1",
		"event":"PAYMENT_RECEIVED",
		"payment":{
			"id":"pay_123",
			"externalReference":"chg-1",
			"billingType":"PIX",
			"status":"RECEIVED",
			"value":100.0,
			"transactionReceiptUrl":"https://asaas.com/receipt/pay_123"
		}
	}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.ReceiptURL != "https://asaas.com/receipt/pay_123" {
		t.Fatalf("got ReceiptURL %q", evt.ReceiptURL)
	}

	got, err := gw.FetchPaymentReceipt(context.Background(), "pay_123")
	if err != nil {
		t.Fatalf("FetchPaymentReceipt: %v", err)
	}
	if got != "https://asaas.com/receipt/pay_123" {
		t.Fatalf("got %q", got)
	}
}

func TestStripeReceiptFetchUsesBaseURLWithoutDoubleV1(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/charges/ch_123":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"receipt_url": "https://pay.stripe.com/receipts/ch_123",
			})
		case "/payment_intents/pi_123":
			if r.URL.Query().Get("expand[]") != "latest_charge" {
				t.Errorf("missing expand[]=latest_charge, got %q", r.URL.RawQuery)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"latest_charge": map[string]any{
					"receipt_url": "https://pay.stripe.com/receipts/pi_123",
				},
			})
		case "/checkout/sessions/cs_123":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"payment_intent": map[string]any{
					"latest_charge": map[string]any{
						"receipt_url": "https://pay.stripe.com/receipts/cs_123",
					},
				},
			})
		default:
			t.Errorf("unexpected Stripe path: %s", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{
		Provider: "stripe",
		APIKey:   "sk_test_123",
		BaseURL:  srv.URL,
	})
	for _, tc := range []struct {
		id   string
		want string
	}{
		{"ch_123", "https://pay.stripe.com/receipts/ch_123"},
		{"pi_123", "https://pay.stripe.com/receipts/pi_123"},
		{"cs_123", "https://pay.stripe.com/receipts/cs_123"},
	} {
		got, err := gw.FetchPaymentReceipt(context.Background(), tc.id)
		if err != nil {
			t.Fatalf("FetchPaymentReceipt(%s): %v", tc.id, err)
		}
		if got != tc.want {
			t.Fatalf("FetchPaymentReceipt(%s) = %q, want %q", tc.id, got, tc.want)
		}
	}
}

func TestMercadoPagoFetchPaymentReceipt(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/payments/98765" {
			t.Errorf("unexpected MP path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":                 98765,
			"external_reference": "chg-mp-1",
			"status":             "approved",
			"transaction_amount": 150.0,
			"payment_type_id":    "bank_transfer",
			"point_of_interaction": map[string]any{
				"transaction_data": map[string]any{
					"ticket_url": "https://www.mercadopago.com.br/payments/98765/ticket",
				},
			},
		})
	}))
	defer srv.Close()

	gw := NewMercadoPagoGateway(GatewayConfig{
		Provider: "mercadopago",
		APIKey:   "mp-token",
		BaseURL:  srv.URL,
	})
	got, err := gw.FetchPaymentReceipt(context.Background(), "98765")
	if err != nil {
		t.Fatalf("FetchPaymentReceipt: %v", err)
	}
	if got != "https://www.mercadopago.com.br/payments/98765/ticket" {
		t.Fatalf("got %q", got)
	}
}

func TestPagarMeParseWebhookExtractsReceiptURL(t *testing.T) {
	gw := NewPagarmeGateway(GatewayConfig{Provider: "pagarme", APIKey: "sk_test", WebhookSecret: "sec"})
	evt, err := gw.ParseWebhookEvent([]byte(`{
		"id":"hook_1",
		"type":"charge.paid",
		"data":{
			"id":"ch_pm_1",
			"code":"chg-pm-1",
			"status":"paid",
			"amount":25000,
			"payment_method":"pix",
			"last_transaction":{
				"receipt_url":"https://pagar.me/receipts/ch_pm_1"
			}
		}
	}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.ReceiptURL != "https://pagar.me/receipts/ch_pm_1" {
		t.Fatalf("got %q", evt.ReceiptURL)
	}
}
