package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── Helpers de roteador de relatórios ───────────────────────────────────────

func dreRouter(repo *capturingReportRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewFinancialReportService(repo)
	h := NewFinancialReportHandler(svc)
	r := gin.New()
	r.GET("/reports/financial/dre", h.DRE)
	return r
}

func cashFlowRouter(repo *capturingReportRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewFinancialReportService(repo)
	h := NewFinancialReportHandler(svc)
	r := gin.New()
	r.GET("/reports/financial/cashflow", h.CashFlow)
	return r
}

func kpisRouter(repo *capturingReportRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewFinancialReportService(repo)
	h := NewFinancialReportHandler(svc)
	r := gin.New()
	r.GET("/reports/financial/kpis", h.KPIs)
	return r
}

// ─── DRE ─────────────────────────────────────────────────────────────────────

func TestDRE_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	r := dreRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/dre?from=2026-01-01&to=2026-01-31", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestDRE_DataInvalidaRetorna400(t *testing.T) {
	// Arrange — data inválida em from → erro de parsing → 400
	r := dreRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/dre?from=data-invalida&to=2026-01-31", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — from inválido → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestDRE_Sucesso200(t *testing.T) {
	// Arrange
	r := dreRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/dre?from=2026-01-01&to=2026-01-31", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── CashFlow ────────────────────────────────────────────────────────────────

func TestCashFlow_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	r := cashFlowRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/cashflow?from=2026-01-01&to=2026-01-31", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCashFlow_GranularidadeInvalidaRetorna400(t *testing.T) {
	// Arrange
	r := cashFlowRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/cashflow?from=2026-01-01&to=2026-01-31&granularity=invalida", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — granularidade inválida → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestCashFlow_Sucesso200(t *testing.T) {
	// Arrange
	r := cashFlowRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/cashflow?from=2026-01-01&to=2026-01-31&granularity=day", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── KPIs ────────────────────────────────────────────────────────────────────

func TestKPIs_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	r := kpisRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/kpis", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestKPIs_Sucesso200(t *testing.T) {
	// Arrange
	r := kpisRouter(&capturingReportRepo{})
	req := httptest.NewRequest(http.MethodGet, "/reports/financial/kpis", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}
