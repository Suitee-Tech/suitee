package providers

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestDefaultRegistry_BuildsAllSevenProviders(t *testing.T) {
	reg := DefaultRegistry()
	cat := reg.Catalog()
	if len(cat) != 7 {
		t.Fatalf("expected 7 providers in catalog, got %d", len(cat))
	}
	for _, cap := range cat {
		cfg := GatewayConfig{
			Provider:      cap.Provider,
			Environment:   "sandbox",
			APIKey:        "sk_test_123",
			WebhookSecret: "whsec_test_123",
		}
		gw, err := reg.Build(cfg)
		if err != nil {
			t.Fatalf("Build(%s) failed: %v", cap.Provider, err)
		}
		if gw.ProviderName() != cap.Provider {
			t.Fatalf("ProviderName() = %q, want %q", gw.ProviderName(), cap.Provider)
		}
	}
}

func TestAsaasV3_SandboxURL_Ping_Customer_Cancel_Fee(t *testing.T) {
	defaultSbx := NewAsaasGateway(GatewayConfig{Provider: "asaas", Environment: "sandbox", APIKey: "k"})
	if defaultSbx.cfg.BaseURL != "https://api-sandbox.asaas.com/v3" {
		t.Fatalf("sandbox BaseURL = %q", defaultSbx.cfg.BaseURL)
	}

	var sawPing, sawCustomerCreate, sawDelete bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/myAccount/status":
			sawPing = true
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"commercialInfo":"APPROVED"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/customers":
			_, _ = w.Write([]byte(`{"data":[]}`))
		case r.Method == http.MethodPost && r.URL.Path == "/customers":
			sawCustomerCreate = true
			_, _ = w.Write([]byte(`{"id":"cus_0001"}`))
		case r.Method == http.MethodPost && r.URL.Path == "/payments":
			raw, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(raw), `"customer":"cus_0001"`) {
				t.Errorf("expected resolved cus_0001, got %s", string(raw))
			}
			_, _ = w.Write([]byte(`{"id":"pay_asaas_1","invoiceUrl":"https://sandbox.asaas.com/i/1"}`))
		case r.Method == http.MethodDelete && r.URL.Path == "/payments/pay_asaas_1":
			sawDelete = true
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"deleted":true}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	gw := NewAsaasGateway(GatewayConfig{Provider: "asaas", Environment: "sandbox", APIKey: "k", BaseURL: srv.URL})
	if err := gw.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	link, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{
		TenantID: "t1", ChargeID: "chg-1", AmountCents: 10000, DueDate: time.Now().Add(48 * time.Hour),
		CustomerName: "Alice", CustomerEmail: "a@example.com", CustomerDoc: "123.456.789-01",
		EnabledMethods: []string{"PIX"},
	})
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.CustomerExternalID != "cus_0001" || link.PSPChargeID != "pay_asaas_1" {
		t.Fatalf("unexpected link: %+v", link)
	}
	if err := gw.CancelPaymentLink(context.Background(), "pay_asaas_1"); err != nil {
		t.Fatalf("CancelPaymentLink: %v", err)
	}
	if !sawPing || !sawCustomerCreate || !sawDelete {
		t.Fatalf("missing calls ping=%v cust=%v del=%v", sawPing, sawCustomerCreate, sawDelete)
	}

	evt, err := gw.ParseWebhookEvent([]byte(`{
		"id":"evt_asaas_99",
		"event":"PAYMENT_RECEIVED",
		"payment":{"id":"pay_asaas_1","externalReference":"chg-1","billingType":"PIX","status":"RECEIVED","value":100.00,"netValue":98.01,"confirmedDate":"2026-12-29"}
	}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.ExternalEventID != "evt_asaas_99" || evt.GatewayFeeCents != 199 || evt.PaymentMethodUsed != "PIX" {
		t.Fatalf("unexpected evt: %+v", evt)
	}
}

func TestAbacatePayV1_RejectsDevModeInProd_AndParsesV1Envelope(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/customer/list":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"data":[]}`))
		case r.Method == http.MethodPost && r.URL.Path == "/billing/create":
			raw, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(raw), `"frequency":"ONE_TIME"`) || !strings.Contains(string(raw), `"products"`) {
				t.Errorf("expected v1 ONE_TIME + products payload, got %s", string(raw))
			}
			_, _ = w.Write([]byte(`{"data":{"id":"bill_1","url":"https://pay.abacatepay.com/b1","devMode":true}}`))
		}
	}))
	defer srv.Close()

	gw := NewAbacatePayGateway(GatewayConfig{Provider: "abacatepay", Environment: "production", APIKey: "k", BaseURL: srv.URL, HTTPClient: srv.Client()})
	if err := gw.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	_, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{
		TenantID: "t1", ChargeID: "chg-ab-1", AmountCents: 5000, DueDate: time.Now().Add(24 * time.Hour),
		CustomerName: "Bob", CustomerEmail: "b@example.com", CustomerDoc: "12345678901", CustomerPhone: "11999990000",
	})
	if !errors.Is(err, ErrPaymentProviderRejected) {
		t.Fatalf("expected devMode=true rejection in production, got %v", err)
	}

	evt, err := gw.ParseWebhookEvent([]byte(`{
		"id":"log_123",
		"event":"billing.paid",
		"devMode":true,
		"data":{"billing":{"id":"bill_1","externalId":"chg-ab-1","paidAmount":5000,"fee":80},"payment":{"method":"PIX"}}
	}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.ExternalEventID != "log_123" || evt.ChargeID != "chg-ab-1" || evt.GatewayFeeCents != 80 || !evt.IsSimulated || evt.PaymentMethodUsed != "PIX" {
		t.Fatalf("unexpected abacate evt: %+v", evt)
	}
}

func TestStripe_IdempotencyKey_UnpaidCompleted_AndCancel(t *testing.T) {
	var sawIdem, sawPIMeta, sawExpire bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/balance":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"available":[]}`))
		case r.Method == http.MethodPost && r.URL.Path == "/checkout/sessions":
			if r.Header.Get("Idempotency-Key") != "" {
				sawIdem = true
			}
			raw, _ := io.ReadAll(r.Body)
			if strings.Contains(string(raw), "payment_intent_data%5Bmetadata%5D%5Bcharge_id%5D=chg-st-1") {
				sawPIMeta = true
			}
			_, _ = w.Write([]byte(`{"id":"cs_test_9","url":"https://checkout.stripe.com/cs_test_9","expires_at":1800000000}`))
		case r.Method == http.MethodPost && r.URL.Path == "/checkout/sessions/cs_test_9/expire":
			sawExpire = true
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"id":"cs_test_9","status":"expired"}`))
		}
	}))
	defer srv.Close()

	gw := NewStripeGateway(GatewayConfig{Provider: "stripe", Environment: "sandbox", APIKey: "sk_test_1", BaseURL: srv.URL})
	if err := gw.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	if _, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{TenantID: "t1", ChargeID: "chg-st-1", AmountCents: 20000}); err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if err := gw.CancelPaymentLink(context.Background(), "cs_test_9"); err != nil {
		t.Fatalf("CancelPaymentLink: %v", err)
	}
	if !sawIdem || !sawPIMeta || !sawExpire {
		t.Fatalf("missing idem=%v piMeta=%v expire=%v", sawIdem, sawPIMeta, sawExpire)
	}

	// Unpaid async checkout.session.completed MUST stay pending.
	evt, err := gw.ParseWebhookEvent([]byte(`{
		"id":"evt_unpaid_1",
		"type":"checkout.session.completed",
		"livemode":false,
		"data":{"object":{"id":"cs_test_9","payment_status":"unpaid","amount_total":20000,"metadata":{"charge_id":"chg-st-1"}}}
	}`))
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.EventType != GatewayEventPaymentPending || !evt.IsSimulated || evt.ExternalEventID != "evt_unpaid_1" {
		t.Fatalf("expected pending + simulated for unpaid completed session, got %+v", evt)
	}
}

func TestPagarmeV5_BasicAuth_LegacySHA1_AndCancel(t *testing.T) {
	var sawDelete bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		wantAuth := "Basic " + base64.StdEncoding.EncodeToString([]byte("sk_test_pgm:"))
		if r.Header.Get("Authorization") != wantAuth {
			t.Errorf("bad Basic Auth: %q", r.Header.Get("Authorization"))
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/orders":
			_, _ = w.Write([]byte(`{"data":[]}`))
		case r.Method == http.MethodPost && r.URL.Path == "/orders":
			_, _ = w.Write([]byte(`{"id":"or_123","charges":[{"id":"ch_456","last_transaction":{"qr_code":"000201...","qr_code_url":"https://pagar.me/qr/456"}}]}`))
		case r.Method == http.MethodDelete && r.URL.Path == "/charges/ch_456":
			sawDelete = true
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"id":"ch_456","status":"canceled"}`))
		}
	}))
	defer srv.Close()

	gw := NewPagarmeGateway(GatewayConfig{Provider: "pagarme", Environment: "sandbox", APIKey: "sk_test_pgm", WebhookSecret: "wh_pgm", BaseURL: srv.URL})
	if err := gw.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	link, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{
		TenantID: "t1", ChargeID: "chg-pgm-1", AmountCents: 15000, DueDate: time.Now().Add(48 * time.Hour),
		CustomerName: "Empresa X", CustomerEmail: "x@example.com", CustomerDoc: "12345678000199", CustomerPhone: "5511999990000",
		EnabledMethods: []string{"PIX"},
	})
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.PSPOrderID != "or_123" || link.PSPChargeID != "ch_456" {
		t.Fatalf("unexpected link: %+v", link)
	}
	if err := gw.CancelPaymentLink(context.Background(), "ch_456"); err != nil {
		t.Fatalf("CancelPaymentLink: %v", err)
	}
	if !sawDelete {
		t.Fatal("expected DELETE /charges/ch_456")
	}

	// Basic Auth webhook verification
	hdr := http.Header{}
	hdr.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte("wh_pgm:")))
	if err := gw.VerifyWebhookSignature(hdr, []byte(`{}`)); err != nil {
		t.Fatalf("Basic Auth webhook failed: %v", err)
	}
	// Legacy X-Hub-Signature sha1= fallback
	body := []byte(`{"id":"hook_1","type":"charge.paid","data":{"id":"ch_456","order":{"id":"or_123","code":"chg-pgm-1"},"paid_amount":15000,"payment_method":"pix"}}`)
	hdrLegacy := http.Header{}
	hdrLegacy.Set("X-Hub-Signature", "sha1="+hmacSHA1Hex([]byte("wh_pgm"), body))
	if err := gw.VerifyWebhookSignature(hdrLegacy, body); err != nil {
		t.Fatalf("legacy sha1 X-Hub-Signature failed: %v", err)
	}

	evt, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	if evt.ExternalEventID != "hook_1" || evt.PSPChargeID != "ch_456" || evt.PSPOrderID != "or_123" || evt.ChargeID != "chg-pgm-1" {
		t.Fatalf("unexpected pagarme evt: %+v", evt)
	}
}

func TestMercadoPago_Manifest_Enricher_AndPreferenceCancel(t *testing.T) {
	now := time.Unix(1700000000, 0).UTC()
	var sawPrefExpire, sawPaymentCancel bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/users/me":
			_, _ = w.Write([]byte(`{"id":1}`))
		case r.Method == http.MethodPost && r.URL.Path == "/checkout/preferences":
			_, _ = w.Write([]byte(`{"id":"pref-abc-1","init_point":"https://mp/pay/1","sandbox_init_point":"https://sandbox.mp/pay/1"}`))
		case r.Method == http.MethodPut && r.URL.Path == "/checkout/preferences/pref-abc-1":
			sawPrefExpire = true
			raw, _ := io.ReadAll(r.Body)
			if !strings.Contains(string(raw), `"expires":true`) {
				t.Errorf("expected expires:true, got %s", string(raw))
			}
			_, _ = w.Write([]byte(`{"id":"pref-abc-1"}`))
		case r.Method == http.MethodPut && r.URL.Path == "/v1/payments/123456":
			sawPaymentCancel = true
			_, _ = w.Write([]byte(`{"id":123456,"status":"cancelled"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/payments/123456":
			_, _ = w.Write([]byte(`{
				"id":123456,
				"external_reference":"chg-mp-1",
				"status":"approved",
				"transaction_amount":100.00,
				"payment_type_id":"pix",
				"fee_details":[
					{"amount":0.99,"fee_payer":"collector"},
					{"amount":5.00,"fee_payer":"payer"}
				]
			}`))
		}
	}))
	defer srv.Close()

	gw := NewMercadoPagoGateway(GatewayConfig{Provider: "mercadopago", Environment: "sandbox", APIKey: "TEST-1", WebhookSecret: "mp_secret", BaseURL: srv.URL})
	gw.now = func() time.Time { return now }

	if err := gw.Ping(context.Background()); err != nil {
		t.Fatalf("Ping: %v", err)
	}
	link, err := gw.CreatePaymentLink(context.Background(), PaymentLinkInput{TenantID: "t1", ChargeID: "chg-mp-1", AmountCents: 10000, DueDate: now.Add(48 * time.Hour)})
	if err != nil {
		t.Fatalf("CreatePaymentLink: %v", err)
	}
	if link.URL != "https://sandbox.mp/pay/1" {
		t.Fatalf("expected sandbox_init_point, got %q", link.URL)
	}
	if err := gw.CancelPaymentLink(context.Background(), "pref-abc-1"); err != nil {
		t.Fatalf("Cancel preference: %v", err)
	}
	if err := gw.CancelPaymentLink(context.Background(), "123456"); err != nil {
		t.Fatalf("Cancel numeric payment: %v", err)
	}
	if !sawPrefExpire || !sawPaymentCancel {
		t.Fatalf("prefExpire=%v payCancel=%v", sawPrefExpire, sawPaymentCancel)
	}

	// Reject unsigned legacy IPN
	if err := gw.VerifyWebhookRequest(http.Header{}, url.Values{"data.id": {"123456"}}, []byte(`{}`)); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected unsigned IPN rejected, got %v", err)
	}

	// Valid v1 manifest signature
	ts := fmt.Sprintf("%d", now.Unix())
	manifest := fmt.Sprintf("id:123456;request-id:req-42;ts:%s;", ts)
	sig := hmacSHA256Hex([]byte("mp_secret"), []byte(manifest))
	hdr := http.Header{}
	hdr.Set("x-signature", fmt.Sprintf("ts=%s,v1=%s", ts, sig))
	hdr.Set("x-request-id", "req-42")
	body := []byte(`{"id":999,"type":"payment","data":{"id":"123456"}}`)
	if err := gw.VerifyWebhookRequest(hdr, url.Values{"data.id": {"123456"}}, body); err != nil {
		t.Fatalf("VerifyWebhookRequest failed: %v", err)
	}
	// Reject query/body data.id mismatch within signature skew window.
	tampered := []byte(`{"id":999,"type":"payment","data":{"id":"999999"}}`)
	if err := gw.VerifyWebhookRequest(hdr, url.Values{"data.id": {"123456"}}, tampered); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("expected mismatched data.id rejected, got %v", err)
	}

	rawEvt, err := gw.ParseWebhookEvent(body)
	if err != nil {
		t.Fatalf("ParseWebhookEvent: %v", err)
	}
	enriched, err := gw.EnrichWebhookEvent(context.Background(), rawEvt)
	if err != nil {
		t.Fatalf("EnrichWebhookEvent: %v", err)
	}
	if enriched.ChargeID != "chg-mp-1" || enriched.EventType != GatewayEventPaymentConfirmed || enriched.GatewayFeeCents != 99 {
		t.Fatalf("expected collector-only fee=99¢, got %+v", enriched)
	}
}

func TestGenericAndSandbox_HMACAndFragmentToken(t *testing.T) {
	// Generic supports base64 + refuses sha1
	genB64 := NewGenericGateway(GatewayConfig{Provider: "generic", WebhookSecret: "sec", WebhookHeader: "X-Custom-Sig", WebhookSigEncoding: "base64", WebhookSigAlgo: "sha256"})
	body := []byte(`{"event_id":"g1","event_type":"payment.confirmed","charge_id":"c1","amount_cents":1000}`)
	hdr := http.Header{}
	hdr.Set("X-Custom-Sig", hmacSHA256Base64([]byte("sec"), body))
	if err := genB64.VerifyWebhookSignature(hdr, body); err != nil {
		t.Fatalf("generic base64 verify failed: %v", err)
	}
	genSHA1 := NewGenericGateway(GatewayConfig{Provider: "generic", WebhookSecret: "sec", WebhookSigAlgo: "sha1"})
	if err := genSHA1.VerifyWebhookSignature(hdr, body); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("generic sha1 must fail closed, got %v", err)
	}

	// Sandbox multi-tenant enforces real HMAC and emits #token= fragment
	now := time.Unix(1700000000, 0).UTC()
	sbx := NewSandboxGatewayWithConfig(GatewayConfig{
		Provider:           "sandbox",
		Environment:        "sandbox",
		WebhookSecret:      "sbx_whsec_123",
		SandboxFrontendURL: "https://app.suitee.com.br",
	})
	sbx.now = func() time.Time { return now }
	link, err := sbx.CreatePaymentLink(context.Background(), PaymentLinkInput{TenantID: "tenant-1", ChargeID: "chg-sbx-1", AmountCents: 12345})
	if err != nil {
		t.Fatalf("sandbox CreatePaymentLink: %v", err)
	}
	if !strings.Contains(link.URL, "#token=") || strings.Contains(link.URL, "?token=") {
		t.Fatalf("expected #token= fragment (never ?token=), got %q", link.URL)
	}
	parts := strings.SplitN(link.URL, "#token=", 2)
	key := resolveSandboxSigningKey(sbx.cfg)
	claims, err := VerifySandboxToken(key, parts[1], now.Add(time.Hour))
	if err != nil || claims.ChargeID != "chg-sbx-1" || claims.TenantID != "tenant-1" {
		t.Fatalf("VerifySandboxToken failed: claims=%+v err=%v", claims, err)
	}
	if _, err := VerifySandboxToken(key, parts[1], now.Add(25*time.Hour)); !errors.Is(err, ErrSandboxTokenInvalid) {
		t.Fatalf("expected expired sandbox token error, got %v", err)
	}
	if err := sbx.VerifyWebhookSignature(http.Header{}, body); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("sandbox multi-tenant must reject unsigned webhook, got %v", err)
	}
	sbxHdr := http.Header{}
	sbxHdr.Set("X-Gateway-Signature", hmacSHA256Hex([]byte("sbx_whsec_123"), body))
	if err := sbx.VerifyWebhookSignature(sbxHdr, body); err != nil {
		t.Fatalf("sandbox valid HMAC failed: %v", err)
	}
	// Empty secret fails closed
	sbxNoSec := NewSandboxGatewayWithConfig(GatewayConfig{Provider: "sandbox", Environment: "sandbox"})
	if err := sbxNoSec.VerifyWebhookSignature(sbxHdr, body); !errors.Is(err, ErrGatewaySignatureInvalid) {
		t.Fatalf("sandbox empty secret must fail closed, got %v", err)
	}
}
