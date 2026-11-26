package handlers

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// setupChargeExtendedRouter cria roteador com endpoints adicionais do ChargeHandler.
func setupChargeExtendedRouter(repo *mockChargeRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewChargeService(repo, nil)
	h := NewChargeHandler(svc)
	r := gin.New()
	r.GET("/charges", h.List)
	r.GET("/charges/contract/:id/security-deposit", h.SecurityDepositBalance)
	r.POST("/charges/:id/notify", h.Notify)
	r.GET("/charges/:id/payment-link", h.GeneratePaymentLink)
	r.POST("/charges/:id/reverse", h.ReverseCharge)
	r.GET("/charges/:id/check-repair", h.CheckRepairRentalAllocations)
	r.POST("/charges/:id/repair", h.RepairRentalAllocations)
	r.GET("/deals/:id/charges/internal", h.ListInternalCharges)
	return r
}

// ─── Testes de GeneratePaymentLink ───────────────────────────────────────────

func TestChargeGeneratePaymentLink_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges/ch-1/payment-link", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestChargeGeneratePaymentLink_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-link-1"
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges/ch-nao-existe/payment-link", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — cobrança não encontrada → 404 (provedor não configurado → 409)
	// Aceita 404 (charge not found) ou 409 (payment provider not configured)
	assert.True(t, rec.Code == http.StatusNotFound || rec.Code == http.StatusConflict,
		"esperava 404 ou 409, obteve %d", rec.Code)
}

// ─── Testes de ReverseCharge ─────────────────────────────────────────────────

func TestChargeReverse_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/charges/ch-1/reverse", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestChargeReverse_SemMotivo(t *testing.T) {
	// Arrange
	tenantID := "tenant-rev-1"
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/charges/ch-1/reverse", bytes.NewBufferString(`{"reason":""}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — motivo vazio → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de CheckRepairRentalAllocations ───────────────────────────────────

func TestChargeCheckRepair_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges/ch-1/check-repair", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de RepairRentalAllocations ───────────────────────────────────────

func TestChargeRepair_SemTenant(t *testing.T) {
	// Arrange — sem body → BindJSON falha → 400
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeExtendedRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/charges/ch-1/repair", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem body e sem credencial interna → 400 ou 401
	assert.True(t, rec.Code == http.StatusBadRequest || rec.Code == http.StatusUnauthorized,
		"esperava 400 ou 401, obteve %d", rec.Code)
}
