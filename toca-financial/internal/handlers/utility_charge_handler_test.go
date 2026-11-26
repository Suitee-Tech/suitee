package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newUtilityChargeRouter cria roteador de testes para o UtilityChargeHandler.
// Reutiliza fakeUtilityAccountRepo definida em utility_account_handler_test.go.
func newUtilityChargeRouter(uaRepo *fakeUtilityAccountRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	chargeRepo := &fakeChargeRepoForReminder{}
	transferRepo := &fakeTransferRepo{}
	txRepo := &fakeTransactionRepo{}
	chargeSvc := service.NewChargeService(chargeRepo, nil)
	utilSvc := service.NewUtilityAccountService(uaRepo)
	transferSvc := service.NewTransferService(transferRepo)
	txSvc := service.NewTransactionService(txRepo)
	h := NewUtilityChargeHandler(chargeSvc, utilSvc, transferSvc, txSvc)
	r := gin.New()
	r.POST("/utility-accounts/:id/charge", h.Create)
	return r
}

// ─── Testes de UtilityChargeHandler.Create ───────────────────────────────────

func TestUtilityChargeCreate_SemTenant(t *testing.T) {
	// Arrange
	r := newUtilityChargeRouter(newFakeUtilityAccountRepo())

	body := map[string]any{
		"reference_month": "2026-11",
		"amount_cents":    15000,
		"due_date":        time.Now().Format(time.RFC3339),
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/utility-accounts/ua-1/charge", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestUtilityChargeCreate_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-uc-1"
	r := newUtilityChargeRouter(newFakeUtilityAccountRepo())

	req := httptest.NewRequest(http.MethodPost, "/utility-accounts/ua-1/charge", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — campos obrigatórios faltando → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestUtilityChargeCreate_ContaNaoEncontrada(t *testing.T) {
	// Arrange — conta não encontrada → 404
	tenantID := "tenant-uc-2"
	r := newUtilityChargeRouter(newFakeUtilityAccountRepo())

	body := map[string]any{
		"reference_month": "2026-11",
		"amount_cents":    15000,
		"due_date":        time.Now().Format(time.RFC3339),
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/utility-accounts/ua-nao-existe/charge", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — conta não encontrada → 404
	assert.Equal(t, http.StatusNotFound, rec.Code)
}
