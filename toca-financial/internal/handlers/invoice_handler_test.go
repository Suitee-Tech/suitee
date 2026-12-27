package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── Fake de invoice.Repository ──────────────────────────────────────────────

type fakeInvoiceRepo struct {
	searchErr error
}

func (f *fakeInvoiceRepo) Create(_ context.Context, _ *invoice.Invoice) error { return nil }
func (f *fakeInvoiceRepo) GetByID(_ context.Context, _, _ string) (*invoice.Invoice, error) {
	return nil, nil
}
func (f *fakeInvoiceRepo) GetBySourceEventID(_ context.Context, _, _ string) (*invoice.Invoice, error) {
	return nil, nil
}
func (f *fakeInvoiceRepo) SumOpenAmountCentsByChargeID(_ context.Context, _, _, _ string) (int64, error) {
	return 0, nil
}
func (f *fakeInvoiceRepo) GetByReferenceID(_ context.Context, _, _ string) ([]*invoice.Invoice, error) {
	return nil, nil
}
func (f *fakeInvoiceRepo) Update(_ context.Context, _ *invoice.Invoice) error { return nil }
func (f *fakeInvoiceRepo) List(_ context.Context, _ string, _ *invoice.Status, _ *string) ([]*invoice.Invoice, error) {
	return nil, nil
}
func (f *fakeInvoiceRepo) Search(_ context.Context, _ string, _ invoice.SearchFilter) ([]*invoice.Invoice, int64, error) {
	return nil, 0, f.searchErr
}

// ─── Router de testes ────────────────────────────────────────────────────────

func newInvoiceRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewInvoiceService(&fakeInvoiceRepo{}, nil)
	h := NewInvoiceHandler(svc)
	r := gin.New()
	r.GET("/invoices", h.List)
	return r
}

// ─── Testes de InvoiceHandler.List ───────────────────────────────────────────

func TestInvoiceList_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	r := newInvoiceRouter()
	req := httptest.NewRequest(http.MethodGet, "/invoices", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestInvoiceList_ComTenantRetorna200(t *testing.T) {
	// Arrange — com tenant, repositório vazio → retorna lista vazia com 200
	r := newInvoiceRouter()
	req := httptest.NewRequest(http.MethodGet, "/invoices", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-inv-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestInvoiceList_MinAmountInvalidoRetorna400(t *testing.T) {
	// Arrange — min_amount não numérico → 400
	r := newInvoiceRouter()
	req := httptest.NewRequest(http.MethodGet, "/invoices?min_amount=abc", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-inv-2")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestInvoiceList_DeadlineExceededRetorna504(t *testing.T) {
	gin.SetMode(gin.TestMode)
	svc := service.NewInvoiceService(&fakeInvoiceRepo{searchErr: context.DeadlineExceeded}, nil)
	h := NewInvoiceHandler(svc)
	r := gin.New()
	r.GET("/invoices", h.List)

	req := httptest.NewRequest(http.MethodGet, "/invoices", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-inv-timeout"))
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)

	assert.Equal(t, http.StatusGatewayTimeout, rec.Code)
}
