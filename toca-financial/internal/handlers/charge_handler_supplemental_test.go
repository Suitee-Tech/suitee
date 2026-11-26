package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// setupChargeListRouter cria um roteador para testar o endpoint List de cobranças.
// Reutiliza mockChargeRepo definido em charge_handler_test.go.
func setupChargeListRouter(repo *mockChargeRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewChargeService(repo, nil)
	h := NewChargeHandler(svc)
	r := gin.New()
	r.GET("/charges", h.List)
	r.GET("/charges/contract/:id/security-deposit", h.SecurityDepositBalance)
	r.POST("/charges/:id/notify", h.Notify)
	return r
}

// ─── Testes de List ───────────────────────────────────────────────────────────

func TestChargeList_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeListRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestChargeList_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-ch-list-1"
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeListRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges?contract_id=cnt-1", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
	// O handler usa service.Search (não List direto), então verificamos apenas o status
}

// ─── Testes de SecurityDepositBalance ────────────────────────────────────────

func TestChargeSecurityDepositBalance_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeListRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges/contract/cnt-1/security-deposit", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestChargeSecurityDepositBalance_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-ch-sdb-1"
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeListRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/charges/contract/cnt-1/security-deposit?held=1500.0", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de Notify ─────────────────────────────────────────────────────────

func TestChargeNotify_SemTenant(t *testing.T) {
	// Arrange
	repo := &mockChargeRepo{charges: make(map[string]*charge.Charge)}
	r := setupChargeListRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/charges/ch-1/notify", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
