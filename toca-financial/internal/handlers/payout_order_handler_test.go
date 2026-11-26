package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newPayoutOrderRouter cria roteador de testes para PayoutOrderHandler.
// Passa nil para os serviços pois os testes exercitam apenas caminhos
// que retornam antes de chamar o serviço (403 de tenant ausente).
func newPayoutOrderRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	h := NewPayoutOrderHandler((*service.PayoutOrderService)(nil), (*service.PayoutOrchestrationService)(nil))
	r := gin.New()
	r.GET("/payout-orders", h.List)
	r.GET("/payout-orders/totals", h.Totals)
	r.GET("/payout-orders/:id", h.GetByID)
	r.POST("/payout-orders/:id/mark-paid", h.MarkPaid)
	r.POST("/payout-orders/:id/cancel", h.Cancel)
	r.POST("/payout-orders/:id/regenerate", h.Regenerate)
	r.POST("/payout-orders/group", h.Group)
	r.POST("/payout-orders/recompute-for-charge", h.RecomputeForCharge)
	return r
}

// ─── Testes de PayoutOrderHandler — caminhos de autenticação ─────────────────

func TestPayoutOrderList_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodGet, "/payout-orders", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderTotals_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodGet, "/payout-orders/totals", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderGetByID_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodGet, "/payout-orders/po-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderMarkPaid_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodPost, "/payout-orders/po-1/mark-paid", nil)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderCancel_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodPost, "/payout-orders/po-1/cancel", nil)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderRegenerate_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodPost, "/payout-orders/po-1/regenerate", nil)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderGroup_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodPost, "/payout-orders/group", nil)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestPayoutOrderRecomputeForCharge_SemTenantRetorna403(t *testing.T) {
	r := newPayoutOrderRouter()
	req := httptest.NewRequest(http.MethodPost, "/payout-orders/recompute-for-charge", nil)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
