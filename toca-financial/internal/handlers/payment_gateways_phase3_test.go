package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

type fakeStepUpVerifier struct {
	err error
}

func (f fakeStepUpVerifier) VerifyScopedStepUp(context.Context, string, string, string, string, string) error {
	return f.err
}

func TestPaymentGatewaySimulator_AllCoreScenariosThroughRealHandler(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const (
		tenantID = "tenant-sim-1"
		cfgID    = "gw-sim-1"
		rawWHKey = "whk_sim_tenant_1_0001"
		whSecret = "sbx_wh_secret_123"
	)

	ch, _ := chargedomain.New("sandbox", "p", "o", "prop", tenantID, chargedomain.TypeOther, "SBX-Test", "2026-12", 1000, time.Now().Add(72*time.Hour))
	ch.ID = "44444444-4444-4444-4444-444444444444"
	ch.IsSandbox = true
	ch.GatewayConfigID = cfgID

	chDup, _ := chargedomain.New("sandbox", "p", "o", "prop", tenantID, chargedomain.TypeOther, "SBX-Dup", "2026-12", 1000, time.Now().Add(72*time.Hour))
	chDup.ID = "55555555-5555-5555-5555-555555555555"
	chDup.IsSandbox = true
	chDup.GatewayConfigID = cfgID

	repo := &countingWebhookRepo{
		webhookMockRepo: webhookMockRepo{
			mockChargeRepo: mockChargeRepo{
				charges: map[string]*chargedomain.Charge{
					ch.ID:    ch,
					chDup.ID: chDup,
				},
			},
		},
	}
	svc := service.NewChargeService(repo, nil)
	store := newFakeWebhookEventStore()
	sbxGW := providers.NewSandboxGatewayWithConfig(providers.GatewayConfig{
		Provider:      "sandbox",
		Environment:   "sandbox",
		WebhookSecret: whSecret,
	})
	src := &fakeResolverSource{
		byWHKey: map[string]*providers.ResolvedGateway{
			gc.HashWebhookKey(rawWHKey): {
				ConfigID:    cfgID,
				TenantID:    tenantID,
				Provider:    "sandbox",
				Environment: "sandbox",
				Status:      "active",
				Revision:    1,
				AllowedIPs:  []string{"127.0.0.1"},
				Gateway:     sbxGW,
			},
		},
	}
	resolver := providers.NewGatewayResolver(src, providers.ResolverOptions{})
	wh := NewPaymentWebhookHandler(nil, svc, nil).WithMultiTenant(resolver, store, nil, nil)
	sim := NewPaymentGatewaySimulator(wh)

	cfg := &gc.Config{
		ID:            cfgID,
		TenantID:      tenantID,
		Provider:      "sandbox",
		Environment:   gc.EnvSandbox,
		AllowedIPs:    []string{"127.0.0.1"},
		WebhookHeader: "X-Gateway-Signature",
	}

	cases := []struct {
		scenario   string
		chargeID   string
		wantPass   bool
		wantStatus int
		wantStamp  string
	}{
		{"payment.confirmed", ch.ID, true, http.StatusOK, "sandbox_validated_at"},
		{"payment.confirmed_duplicate", chDup.ID, true, http.StatusOK, "duplicate_test_passed_at"},
		{"payment.pending", ch.ID, true, http.StatusAccepted, ""},
		{"payment.failed", ch.ID, true, http.StatusAccepted, ""},
		{"payment.refunded", ch.ID, true, http.StatusAccepted, ""},
		{"signature_invalid", ch.ID, true, http.StatusForbidden, "invalid_sig_test_passed_at"},
		{"ip_blocked", ch.ID, true, http.StatusForbidden, ""},
		{"tenant_mismatch", ch.ID, true, http.StatusNotFound, ""},
		{"environment_mismatch", ch.ID, true, http.StatusUnprocessableEntity, ""},
	}
	for _, tc := range cases {
		t.Run(tc.scenario, func(t *testing.T) {
			res, err := sim.Run(context.Background(), cfg, rawWHKey, whSecret, GatewaySimulateInput{
				GatewayConfigID: cfgID,
				ChargeID:        tc.chargeID,
				Scenario:        tc.scenario,
				AmountCents:     1000,
			})
			if err != nil {
				t.Fatalf("Run(%s) error: %v", tc.scenario, err)
			}
			if res.Passed != tc.wantPass || res.HTTPStatus != tc.wantStatus || res.StampColumn != tc.wantStamp {
				t.Fatalf("Run(%s) = %+v, want pass=%v status=%d stamp=%q", tc.scenario, res, tc.wantPass, tc.wantStatus, tc.wantStamp)
			}
		})
	}
}

func TestSandboxCheckoutHandler_RejectsQueryTokenAndRealCharges(t *testing.T) {
	gin.SetMode(gin.TestMode)
	chReal, _ := chargedomain.New("c", "p", "o", "prop", "tenant-1", chargedomain.TypeRent, "Real", "2026-12", 10000, time.Now().Add(24*time.Hour))
	chReal.ID = "66666666-6666-6666-6666-666666666666"
	chReal.IsSandbox = false

	repo := &countingWebhookRepo{
		webhookMockRepo: webhookMockRepo{
			mockChargeRepo: mockChargeRepo{charges: map[string]*chargedomain.Charge{chReal.ID: chReal}},
		},
	}
	svc := service.NewChargeService(repo, nil)
	h := NewSandboxCheckoutHandler(svc, nil, nil, nil, nil)
	r := gin.New()
	r.GET("/api/v1/public/sandbox-checkout/:chargeId", h.Get)

	// Query token MUST be ignored -> 401
	wQuery := httptest.NewRecorder()
	r.ServeHTTP(wQuery, httptest.NewRequest(http.MethodGet, "/api/v1/public/sandbox-checkout/"+chReal.ID+"?token=abc.def", nil))
	if wQuery.Code != http.StatusUnauthorized {
		t.Fatalf("query token must be rejected with 401, got %d", wQuery.Code)
	}
	if wQuery.Header().Get("Referrer-Policy") != "no-referrer" ||
		wQuery.Header().Get("X-Frame-Options") != "DENY" ||
		wQuery.Header().Get("Content-Security-Policy") != "frame-ancestors 'none'" {
		t.Fatalf("missing sandbox security headers: %v", wQuery.Header())
	}

	// Real charge with Authorization header MUST return 404 (never exposed!)
	reqReal := httptest.NewRequest(http.MethodGet, "/api/v1/public/sandbox-checkout/"+chReal.ID, nil)
	reqReal.Header.Set("Authorization", "Sandbox abc.def")
	wReal := httptest.NewRecorder()
	r.ServeHTTP(wReal, reqReal)
	if wReal.Code != http.StatusNotFound {
		t.Fatalf("real charge must return 404 on sandbox checkout, got %d (%s)", wReal.Code, wReal.Body.String())
	}
}

func TestPaymentGatewaysHandler_RequireProductionStepUpStatusCodes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name     string
		verifier StepUpVerifier
		code     string
		wantHTTP int
	}{
		{"missing_code_428", fakeStepUpVerifier{}, "", http.StatusPreconditionRequired},
		{"invalid_code_403", fakeStepUpVerifier{err: clients.ErrStepUpInvalid}, "000000", http.StatusForbidden},
		{"rate_limited_429", fakeStepUpVerifier{err: clients.ErrStepUpRateLimited}, "111111", http.StatusTooManyRequests},
		{"valid_code_ok", fakeStepUpVerifier{}, "123456", http.StatusOK},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := &PaymentGatewaysHandler{StepUp: tc.verifier}
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request = httptest.NewRequest(http.MethodPost, "/", bytes.NewReader(nil))
			c.Set("user_id", "acc-1")
			ok := h.requireProductionStepUp(c, "tenant-1", "payment_gateway.production.activate", "gw-1", tc.code)
			if tc.wantHTTP == http.StatusOK {
				if !ok {
					t.Fatalf("expected step-up ok, got status=%d body=%s", w.Code, w.Body.String())
				}
				return
			}
			if ok || w.Code != tc.wantHTTP {
				var parsed map[string]any
				_ = json.Unmarshal(w.Body.Bytes(), &parsed)
				t.Fatalf("expected ok=false status=%d, got ok=%v status=%d body=%v", tc.wantHTTP, ok, w.Code, parsed)
			}
		})
	}
}

type errChargeRepo struct {
	mockChargeRepo
	tenantErr error
	getErr    error
}

func (r *errChargeRepo) GetTenantByChargeID(context.Context, string) (string, error) {
	if r.tenantErr != nil {
		return "", r.tenantErr
	}
	return "tenant-1", nil
}

func (r *errChargeRepo) GetByID(context.Context, string, string) (*chargedomain.Charge, error) {
	return nil, r.getErr
}

func TestRespondGatewayLookupError_DistinguishesNotFoundFromTimeout(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name string
		err  error
		want int
	}{
		{"not_found_404", gc.ErrNotFound, http.StatusNotFound},
		{"deadline_exceeded_504", context.DeadlineExceeded, http.StatusGatewayTimeout},
		{"unexpected_500", errors.New("boom"), http.StatusInternalServerError},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
			respondGatewayLookupError(c, tc.err)
			if w.Code != tc.want {
				t.Fatalf("respondGatewayLookupError(%v) = %d, want %d (body=%s)", tc.err, w.Code, tc.want, w.Body.String())
			}
		})
	}
}

func TestSandboxCheckoutHandler_DBTimeoutReturns504Not404(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cases := []struct {
		name string
		repo *errChargeRepo
		want int
	}{
		{"tenant_timeout_504", &errChargeRepo{tenantErr: context.DeadlineExceeded}, http.StatusGatewayTimeout},
		{"tenant_not_found_404", &errChargeRepo{tenantErr: chargedomain.ErrNotFound}, http.StatusNotFound},
		{"charge_timeout_504", &errChargeRepo{getErr: context.DeadlineExceeded}, http.StatusGatewayTimeout},
		{"charge_not_found_404", &errChargeRepo{getErr: chargedomain.ErrNotFound}, http.StatusNotFound},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			svc := service.NewChargeService(tc.repo, nil)
			h := NewSandboxCheckoutHandler(svc, nil, nil, nil, nil)
			r := gin.New()
			r.GET("/api/v1/public/sandbox-checkout/:chargeId", h.Get)
			req := httptest.NewRequest(http.MethodGet, "/api/v1/public/sandbox-checkout/77777777-7777-7777-7777-777777777777", nil)
			req.Header.Set("Authorization", "Sandbox abc.def")
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("%s: got %d, want %d (body=%s)", tc.name, w.Code, tc.want, w.Body.String())
			}
		})
	}
}

func TestPaymentGatewaysOnda1ValidationsAndMasking(t *testing.T) {
	if _, err := validateAllowedIPs([]string{"192.0.2.1", "10.0.0.0/8", "  "}); err != nil {
		t.Fatalf("expected valid IPs, got %v", err)
	}
	if _, err := validateAllowedIPs([]string{"not-an-ip"}); err == nil {
		t.Fatal("expected invalid IP error")
	}

	gotMethods, err := validateEnabledMethods("asaas", []string{"pix", "BOLETO", "pix"})
	if err != nil || len(gotMethods) != 2 || gotMethods[0] != "PIX" || gotMethods[1] != "BOLETO" {
		t.Fatalf("unexpected validated methods: %v err=%v", gotMethods, err)
	}
	if _, err := validateEnabledMethods("asaas", []string{}); err == nil {
		t.Fatal("expected empty enabled_methods error")
	}
	if _, err := validateEnabledMethods("asaas", []string{"CRYPTO"}); err == nil {
		t.Fatal("expected unsupported method error")
	}

	if err := validateOptionalRedirectURL("", true); err != nil {
		t.Fatalf("empty redirect URL should be allowed: %v", err)
	}
	if err := validateOptionalRedirectURL("http://example.com/ok", true); err == nil {
		t.Fatal("http redirect URL must be rejected in release")
	}
	if err := validateOptionalRedirectURL("https://example.com/ok", true); err != nil {
		t.Fatalf("https redirect URL should be allowed: %v", err)
	}

	hexSig := signSandboxWebhookBody("sec", "hex", []byte(`{"a":1}`))
	b64Sig := signSandboxWebhookBody("sec", "base64", []byte(`{"a":1}`))
	if hexSig == "" || b64Sig == "" || hexSig == b64Sig {
		t.Fatalf("expected distinct hex/base64 signatures: hex=%q b64=%q", hexSig, b64Sig)
	}

	cfg := &gc.Config{
		ID:              "gw-1",
		Provider:        "generic",
		Environment:     gc.EnvSandbox,
		BaseURLOverride: "https://sandbox.psp.example",
		SuccessURL:      "https://app.example/ok",
		CancelURL:       "https://app.example/cancel",
	}
	masked := cfg.ToMasked("https://api.example", "whk_123456", true)
	if masked.BaseURLOverride != cfg.BaseURLOverride {
		t.Fatalf("MaskedConfig dropped base_url_override: got %q, want %q", masked.BaseURLOverride, cfg.BaseURLOverride)
	}
}
