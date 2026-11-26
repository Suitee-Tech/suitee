package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// rentalListRouterHelper cria um roteador que registra a rota List do RentalHandler.
// Reutiliza mockRentalRepo definido em rental_handler_test.go.
func rentalListRouterHelper(repo *mockRentalRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewRentalService(repo, nil)
	h := NewRentalHandler(svc)
	r := gin.New()
	r.GET("/rentals", h.List)
	return r
}

// ─── Testes de RentalHandler.List ────────────────────────────────────────────

func TestRentalList_SemTenant(t *testing.T) {
	// Arrange — sem tenant → 403
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals?property_id=prop-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRentalList_SemFiltro(t *testing.T) {
	// Arrange — com tenant mas sem nenhum filtro → 400
	tenantID := "tenant-rental-list-1"
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestRentalList_ComPropertyID(t *testing.T) {
	// Arrange — com property_id → 200
	tenantID := "tenant-rental-list-2"
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals?property_id=prop-abc", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestRentalList_ComLeadIDSemRole(t *testing.T) {
	// Arrange — lead_id sem role válido → 400
	tenantID := "tenant-rental-list-3"
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals?lead_id=lead-1", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — role inválido → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestRentalList_ComLeadIDERole(t *testing.T) {
	// Arrange — lead_id com role válido → 200
	tenantID := "tenant-rental-list-4"
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals?lead_id=lead-1&role=tenant", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestRentalList_ComDealID(t *testing.T) {
	// Arrange — deal_id → 200
	tenantID := "tenant-rental-list-5"
	r := rentalListRouterHelper(newMockRentalRepo())

	req := httptest.NewRequest(http.MethodGet, "/rentals?deal_id=deal-1", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}
