package handlers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// ── mock gateway ─────────────────────────────────────────────────────────────

type mockGateway struct {
	verifyErr    error
	parseResult  *providers.GatewayWebhookEvent
	parseErr     error
	providerName string
}

func (m *mockGateway) ProviderName() string { return m.providerName }
func (m *mockGateway) CreatePaymentLink(_ context.Context, _ providers.PaymentLinkInput) (*providers.PaymentLink, error) {
	return nil, nil
}
func (m *mockGateway) VerifyWebhookSignature(_ http.Header, _ []byte) error { return m.verifyErr }
func (m *mockGateway) ParseWebhookEvent(_ []byte) (*providers.GatewayWebhookEvent, error) {
	return m.parseResult, m.parseErr
}

// ── mock charge repo for webhook tests ────────────────────────────────────────

type webhookMockRepo struct {
	mockChargeRepo
	tenantByChargeID    string
	tenantByChargeIDErr error
	markPaidErr         error
}

func (r *webhookMockRepo) GetTenantByChargeID(_ context.Context, _ string) (string, error) {
	return r.tenantByChargeID, r.tenantByChargeIDErr
}

// MarkPaidIdempotent-aware repo: delegates through the base mock which stores charges.
// We override the error path via the service's underlying repo stub.

// ── helpers ──────────────────────────────────────────────────────────────────

func newWebhookRouter(gw providers.PaymentGateway, svc *service.ChargeService, allowedIPs []string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	h := NewPaymentWebhookHandler(gw, svc, allowedIPs)
	r := gin.New()
	r.POST("/webhooks/payment", h.Handle)
	return r
}

func stripeSignatureHeader(secret string, body []byte) http.Header {
	ts := fmt.Sprintf("%d", time.Now().Unix())
	payload := append([]byte(ts+"."), body...)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(payload)
	sig := hex.EncodeToString(mac.Sum(nil))
	h := http.Header{}
	h.Set("Stripe-Signature", fmt.Sprintf("t=%s,v1=%s", ts, sig))
	return h
}

func stripeInvalidSignatureHeader() http.Header {
	h := http.Header{}
	h.Set("Stripe-Signature", "t=1234567890,v1=forged_invalid_hex_signature")
	return h
}

// ── table-driven tests ────────────────────────────────────────────────────────

func TestPaymentWebhookHandler_GatewayNil_Returns503(t *testing.T) {
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(nil, svc, nil)

	body := []byte(`{"event":"PAYMENT_RECEIVED"}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 for nil gateway, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestPaymentWebhookHandler_IPBlocked_Returns403(t *testing.T) {
	gw := &mockGateway{providerName: "stripe"}
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	// Allowlist contains only 10.0.0.1; test client will be 192.0.2.1 (via RemoteAddr)
	r := newWebhookRouter(gw, svc, []string{"10.0.0.1"})

	body := []byte(`{"event":"PAYMENT_RECEIVED"}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	req.RemoteAddr = "192.0.2.1:9999"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for blocked IP, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestPaymentWebhookHandler_IPAllowedByCIDR_ReturnsNot403(t *testing.T) {
	confirmedEvt := &providers.GatewayWebhookEvent{
		EventType:   providers.GatewayEventPaymentConfirmed,
		ChargeID:    "chg-cidr-01",
		ExternalID:  "ext-01",
		AmountCents: 1000,
		PaidAt:      time.Now().UTC(),
		Provider:    "stripe",
	}
	gw := &mockGateway{providerName: "stripe", parseResult: confirmedEvt}

	// Seed a charge the webhook will look up
	ch, _ := chargedomain.New("c-1", "t-1", "o-1", "p-1", "tenant-cidr", chargedomain.TypeRent, "Aluguel", "2026-01", 1000, time.Now().Add(24*time.Hour))
	ch.ID = "chg-cidr-01"
	repo := &webhookMockRepo{
		mockChargeRepo:   mockChargeRepo{charges: map[string]*chargedomain.Charge{"chg-cidr-01": ch}},
		tenantByChargeID: "tenant-cidr",
	}
	svc := service.NewChargeService(repo, nil)
	// CIDR 192.0.2.0/24 covers 192.0.2.5
	r := newWebhookRouter(gw, svc, []string{"192.0.2.0/24"})

	body := []byte(`{"type":"checkout.session.completed"}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	req.RemoteAddr = "192.0.2.5:4567"
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code == http.StatusForbidden {
		t.Fatalf("CIDR-matched IP should not be blocked, got 403. Body: %s", w.Body.String())
	}
}

func TestWebhookSignatureStripe_InvalidToken_Returns403(t *testing.T) {
	gw := &mockGateway{
		providerName: "stripe",
		verifyErr:    providers.ErrGatewaySignatureInvalid,
	}
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	body := []byte(`{"type":"checkout.session.completed","data":{"object":{"metadata":{"charge_id":"chg-1"}}}}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	// Forge an invalid Stripe-Signature header
	for k, vs := range stripeInvalidSignatureHeader() {
		for _, v := range vs {
			req.Header.Set(k, v)
		}
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("forged Stripe signature: expected 403, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestWebhookSignatureAsaas_InvalidToken_Returns403(t *testing.T) {
	gw := &mockGateway{
		providerName: "asaas",
		verifyErr:    providers.ErrGatewaySignatureInvalid,
	}
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	body, _ := json.Marshal(map[string]any{"event": "PAYMENT_RECEIVED", "payment": map[string]any{"id": "pay-1", "externalReference": "chg-1", "value": 10.0}})
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	// Forge an invalid Asaas token
	req.Header.Set("asaas-access-token", "FORGED_TOKEN_INVALID")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("forged Asaas token: expected 403, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestPaymentWebhookHandler_ChargeAlreadyPaid_Returns200WithAlreadyPaid(t *testing.T) {
	// Gateway accepts the event (no sig error), returns a confirmed event.
	confirmedEvt := &providers.GatewayWebhookEvent{
		EventType:   providers.GatewayEventPaymentConfirmed,
		ChargeID:    "chg-paid",
		ExternalID:  "ext-paid",
		AmountCents: 1000,
		PaidAt:      time.Now().UTC(),
		Provider:    "stripe",
	}
	gw := &mockGateway{providerName: "stripe", parseResult: confirmedEvt}

	// Seed a charge already PAID with the same paymentID ("ext-paid").
	// markPaidIdempotent finds the existing payment entry and returns
	// the charge as-is (idempotent), so the handler writes 200 OK.
	ch, _ := chargedomain.New("c-1", "t-1", "o-1", "p-1", "tenant-123", chargedomain.TypeRent, "Aluguel", "2026-01", 1000, time.Now().Add(24*time.Hour))
	ch.ID = "chg-paid"
	// Apply the same payment that the webhook will try to replay so the idempotent
	// path returns (c, nil) instead of an error.
	_, _ = ch.ApplyPayment("ext-paid", 10.0, "stripe", time.Now().UTC())

	repo := &webhookMockRepo{
		mockChargeRepo:   mockChargeRepo{charges: map[string]*chargedomain.Charge{"chg-paid": ch}},
		tenantByChargeID: "tenant-123",
	}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	body := []byte(`{}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("idempotent replay: expected 200, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestPaymentWebhookHandler_GatewayChargeNotFound_Returns400(t *testing.T) {
	gw := &mockGateway{
		providerName: "stripe",
		parseErr:     providers.ErrGatewayChargeNotFound,
	}
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	body := []byte(`{"type":"checkout.session.completed","data":{"object":{}}}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("missing charge_id: expected 400, got %d. Body: %s", w.Code, w.Body.String())
	}
}

func TestPaymentWebhookHandler_UnrecognizedEvent_Returns202(t *testing.T) {
	gw := &mockGateway{
		providerName: "stripe",
		parseErr:     providers.ErrGatewayEventNotRecognized,
	}
	repo := &webhookMockRepo{mockChargeRepo: mockChargeRepo{charges: make(map[string]*chargedomain.Charge)}}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	body := []byte(`{"type":"some.unknown.event"}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader(body))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusAccepted {
		t.Fatalf("unrecognized event: expected 202, got %d. Body: %s", w.Code, w.Body.String())
	}
}

type tenantRecordingWebhookRepo struct {
	webhookMockRepo
	seenCtxTenantID string
}

func (r *tenantRecordingWebhookRepo) GetByID(ctx context.Context, tenantID, id string) (*chargedomain.Charge, error) {
	if tid, err := pkgcontext.GetTenantID(ctx); err == nil {
		r.seenCtxTenantID = tid
	}
	return r.webhookMockRepo.GetByID(ctx, tenantID, id)
}

func TestPaymentWebhookHandler_ConfirmedEventSetsTenantContext(t *testing.T) {
	confirmedEvt := &providers.GatewayWebhookEvent{
		EventType:   providers.GatewayEventPaymentConfirmed,
		ChargeID:    "chg-open",
		ExternalID:  "ext-1",
		AmountCents: 1000,
		PaidAt:      time.Now().UTC(),
		Provider:    "stripe",
	}
	gw := &mockGateway{providerName: "stripe", parseResult: confirmedEvt}
	ch, _ := chargedomain.New("c-1", "t-1", "o-1", "p-1", "tenant-123", chargedomain.TypeRent, "Aluguel", "2026-01", 1000, time.Now().Add(24*time.Hour))
	ch.ID = "chg-open"

	repo := &tenantRecordingWebhookRepo{
		webhookMockRepo: webhookMockRepo{
			mockChargeRepo:   mockChargeRepo{charges: map[string]*chargedomain.Charge{"chg-open": ch}},
			tenantByChargeID: "tenant-123",
		},
	}
	svc := service.NewChargeService(repo, nil)
	r := newWebhookRouter(gw, svc, nil)

	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment", bytes.NewReader([]byte(`{}`)))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", w.Code, w.Body.String())
	}
	if repo.seenCtxTenantID != "tenant-123" {
		t.Fatalf("expected WithTenantID(ctx, \"tenant-123\") before MarkPaidIdempotent, got %q", repo.seenCtxTenantID)
	}
}
