package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeTenantFinancialSettingsRepo implementa o repositório em memória.
type fakeTenantFinancialSettingsRepo struct {
	data map[string]*tenant_financial_settings.Settings
}

func newFakeTenantFinancialSettingsRepo() *fakeTenantFinancialSettingsRepo {
	return &fakeTenantFinancialSettingsRepo{
		data: map[string]*tenant_financial_settings.Settings{},
	}
}

func (r *fakeTenantFinancialSettingsRepo) Get(_ context.Context, tenantID string) (*tenant_financial_settings.Settings, error) {
	s, ok := r.data[tenantID]
	if !ok {
		return tenant_financial_settings.New(tenantID), nil
	}
	return s, nil
}

func (r *fakeTenantFinancialSettingsRepo) Upsert(_ context.Context, s *tenant_financial_settings.Settings) error {
	r.data[s.TenantID] = s
	return nil
}

func newTestTenantFinancialSettingsRouter(repo *fakeTenantFinancialSettingsRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewTenantFinancialSettingsService(repo)
	h := NewTenantFinancialSettingsHandler(svc)
	r := gin.New()
	r.GET("/financial-settings", h.Get)
	r.PUT("/financial-settings", h.Update)
	return r
}

// TestTenantFinancialSettingsGet_Sucesso retorna 200.
func TestTenantFinancialSettingsGet_Sucesso(t *testing.T) {
	repo := newFakeTenantFinancialSettingsRepo()
	r := newTestTenantFinancialSettingsRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/financial-settings", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTenantFinancialSettingsGet_SemTenant retorna 403.
func TestTenantFinancialSettingsGet_SemTenant(t *testing.T) {
	repo := newFakeTenantFinancialSettingsRepo()
	r := newTestTenantFinancialSettingsRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/financial-settings", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTenantFinancialSettingsUpdate_Sucesso atualiza um campo parcialmente.
func TestTenantFinancialSettingsUpdate_Sucesso(t *testing.T) {
	repo := newFakeTenantFinancialSettingsRepo()
	r := newTestTenantFinancialSettingsRouter(repo)

	feePct := 3.5
	body, _ := json.Marshal(map[string]any{"default_late_fee_pct": feePct})
	req := httptest.NewRequest(http.MethodPut, "/financial-settings", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}

	var payload map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode: %v", err)
	}
	data, _ := payload["data"].(map[string]any)
	if data["default_late_fee_pct"] != feePct {
		t.Fatalf("default_late_fee_pct = %v, want %v", data["default_late_fee_pct"], feePct)
	}
}

// TestTenantFinancialSettingsUpdate_SemTenant retorna 403.
func TestTenantFinancialSettingsUpdate_SemTenant(t *testing.T) {
	repo := newFakeTenantFinancialSettingsRepo()
	r := newTestTenantFinancialSettingsRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/financial-settings", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTenantFinancialSettingsUpdate_TodosOsCampos verifica que múltiplos campos são aceitos.
func TestTenantFinancialSettingsUpdate_TodosOsCampos(t *testing.T) {
	repo := newFakeTenantFinancialSettingsRepo()
	r := newTestTenantFinancialSettingsRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"default_late_fee_pct":              2.0,
		"default_monthly_interest_pct":      1.0,
		"default_due_day":                   10,
		"default_commission_pct_rent":       100.0,
		"default_commission_pct_sale":       6.0,
		"default_currency":                  "BRL",
		"payout_proof_required":             true,
		"default_inss_pct":                  11.0,
		"default_iss_pct":                   3.0,
		"admin_fee_pct":                     10.0,
		"default_lease_term_months":         30,
		"delinquency_auto_case_after_days":  5,
		"hold_transfers_on_delinquency":     true,
		"delinquency_hold_min_share_pct":    50,
	})
	req := httptest.NewRequest(http.MethodPut, "/financial-settings", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-2")
	ctx = pkgctx.WithAccountID(ctx, "admin-2")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}
