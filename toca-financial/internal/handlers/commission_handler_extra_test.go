package handlers

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	services "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newCommissionExtendedRouter cria roteador com endpoints adicionais do CommissionHandler.
// Reutiliza fakeCommissionRepo definido em commission_handler_basic_test.go.
func newCommissionExtendedRouter(repo *fakeCommissionRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewCommissionService(repo)
	h := NewCommissionHandler(svc)
	r := gin.New()
	r.POST("/commissions/:id/reverse", h.ReverseCommission)
	r.DELETE("/commissions/:id/deductions/:deductionId", h.RemoveDeduction)
	r.POST("/commissions/:id/approve", h.ApproveCommission)
	r.POST("/commissions/:id/mark-paid", h.MarkPaid)
	r.POST("/commissions/:id/cancel", h.CancelCommission)
	return r
}

// ─── Testes de ReverseCommission ─────────────────────────────────────────────

func TestReverseCommission_SemTenant(t *testing.T) {
	// Arrange
	r := newCommissionExtendedRouter(newFakeCommissionRepo())

	req := httptest.NewRequest(http.MethodPost, "/commissions/comm-1/reverse", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de RemoveDeduction ────────────────────────────────────────────────

func TestRemoveDeduction_SemTenant(t *testing.T) {
	// Arrange
	r := newCommissionExtendedRouter(newFakeCommissionRepo())

	req := httptest.NewRequest(http.MethodDelete, "/commissions/comm-1/deductions/ded-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — sem tenant → 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
