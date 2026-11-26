package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── Fakes para SaleBillingPlanService ───────────────────────────────────────

// fakeSalePlanRepo implementa sale_billing_plan.Repository para testes.
type fakeSalePlanRepo struct {
	plans map[string]*sale_billing_plan.SaleBillingPlan // keyed by id
	byContract map[string]*sale_billing_plan.SaleBillingPlan // keyed by contractID
}

func newFakeSalePlanRepo() *fakeSalePlanRepo {
	return &fakeSalePlanRepo{
		plans:      make(map[string]*sale_billing_plan.SaleBillingPlan),
		byContract: make(map[string]*sale_billing_plan.SaleBillingPlan),
	}
}

func (f *fakeSalePlanRepo) Create(_ context.Context, plan *sale_billing_plan.SaleBillingPlan) (*sale_billing_plan.SaleBillingPlan, error) {
	f.plans[plan.ID] = plan
	return plan, nil
}
func (f *fakeSalePlanRepo) GetByID(_ context.Context, _, id string) (*sale_billing_plan.SaleBillingPlan, error) {
	return f.plans[id], nil
}
func (f *fakeSalePlanRepo) GetByContractID(_ context.Context, _, contractID string) (*sale_billing_plan.SaleBillingPlan, error) {
	return f.byContract[contractID], nil
}
func (f *fakeSalePlanRepo) Update(_ context.Context, plan *sale_billing_plan.SaleBillingPlan) error {
	f.plans[plan.ID] = plan
	return nil
}
func (f *fakeSalePlanRepo) Delete(_ context.Context, _, id string) error {
	delete(f.plans, id)
	return nil
}

// newSalePlanRouter cria roteador de testes para o SaleBillingPlanHandler.
// Usa fakeChargeRepoForReminder (já definido em reminder_rule_handler_test.go)
// como charge repo para o ChargeService.
func newSalePlanRouter(repo *fakeSalePlanRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	chargeRepo := &fakeChargeRepoForReminder{}
	chargeSvc := service.NewChargeService(chargeRepo, nil)
	svc := service.NewSaleBillingPlanService(repo, chargeSvc)
	h := NewSaleBillingPlanHandler(svc)
	r := gin.New()
	r.POST("/sale-billing-plans/contracts/:id", h.Create)
	r.GET("/sale-billing-plans/contracts/:id", h.GetByContract)
	r.POST("/sale-billing-plans/drafts/deals/:id", h.UpsertDraft)
	r.GET("/sale-billing-plans/drafts/deals/:id", h.GetDraft)
	return r
}

// ─── Testes de Create ─────────────────────────────────────────────────────────

func TestSalePlanCreate_SemTenant(t *testing.T) {
	// Arrange
	r := newSalePlanRouter(newFakeSalePlanRepo())

	body := map[string]any{
		"mode":              "SINGLE",
		"total_amount":      150000.0,
		"installment_count": 1,
		"first_due_date":    time.Now().Format(time.RFC3339),
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/sale-billing-plans/contracts/cnt-1", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestSalePlanCreate_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-sale-1"
	r := newSalePlanRouter(newFakeSalePlanRepo())

	req := httptest.NewRequest(http.MethodPost, "/sale-billing-plans/contracts/cnt-1", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — campos obrigatórios faltando → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GetByContract ──────────────────────────────────────────────────

func TestSalePlanGetByContract_SemTenant(t *testing.T) {
	// Arrange
	r := newSalePlanRouter(newFakeSalePlanRepo())

	req := httptest.NewRequest(http.MethodGet, "/sale-billing-plans/contracts/cnt-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestSalePlanGetByContract_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-sale-2"
	r := newSalePlanRouter(newFakeSalePlanRepo())

	req := httptest.NewRequest(http.MethodGet, "/sale-billing-plans/contracts/cnt-nao-existe", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — plano não encontrado → 404
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestSalePlanGetByContract_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-sale-3"
	repo := newFakeSalePlanRepo()
	plan := &sale_billing_plan.SaleBillingPlan{
		ID:         "plan-1",
		TenantID:   tenantID,
		ContractID: "cnt-with-plan",
	}
	repo.plans["plan-1"] = plan
	repo.byContract["cnt-with-plan"] = plan
	r := newSalePlanRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/sale-billing-plans/contracts/cnt-with-plan", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de UpsertDraft ────────────────────────────────────────────────────

func TestSalePlanUpsertDraft_SemTenant(t *testing.T) {
	// Arrange
	r := newSalePlanRouter(newFakeSalePlanRepo())

	body := map[string]any{
		"mode":              "SINGLE",
		"total_amount":      150000.0,
		"installment_count": 1,
		"first_due_date":    time.Now().Format(time.RFC3339),
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/sale-billing-plans/drafts/deals/deal-1", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestSalePlanUpsertDraft_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-sale-4"
	r := newSalePlanRouter(newFakeSalePlanRepo())

	req := httptest.NewRequest(http.MethodPost, "/sale-billing-plans/drafts/deals/deal-1", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — campos obrigatórios faltando → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GetDraft ───────────────────────────────────────────────────────

func TestSalePlanGetDraft_SemTenant(t *testing.T) {
	// Arrange
	r := newSalePlanRouter(newFakeSalePlanRepo())

	req := httptest.NewRequest(http.MethodGet, "/sale-billing-plans/drafts/deals/deal-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
