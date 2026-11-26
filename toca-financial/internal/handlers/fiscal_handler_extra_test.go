package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newFiscalHandlerRouterExtended adiciona os endpoints ainda não cobertos ao roteador de testes.
func newFiscalHandlerRouterExtended(repo service.FiscalRepository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	svc := service.NewFiscalService(repo)
	h := NewFiscalHandler(svc)
	r.GET("/fiscal/calendar", h.GetCalendar)
	r.GET("/fiscal/dimob/:year", h.GetDimobStatus)
	r.GET("/fiscal/dimob/:year/download", h.DownloadDimob)
	r.POST("/fiscal/dimob/generate", h.GenerateDimob)
	r.POST("/fiscal/nfse", h.IssueNfse)
	r.GET("/fiscal/nfse", h.ListNfse)
	r.GET("/fiscal/informes", h.ListInformes)
	r.POST("/fiscal/informes/generate", h.GenerateInformes)
	r.GET("/fiscal/informes/:id/pdf", h.DownloadInformePDF)
	r.GET("/fiscal/reports", h.ListReports)
	r.POST("/fiscal/reports/:id/archive", h.ArchiveReport)
	r.GET("/fiscal/reports/:id/download", h.DownloadReport)
	return r
}

// ─── Testes de DownloadDimob ─────────────────────────────────────────────────

func TestFiscalDownloadDimob_SemTenantRetorna403(t *testing.T) {
	// Arrange — sem tenant no contexto
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodGet, "/fiscal/dimob/2025/download", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalDownloadDimob_AnoInvalidoRetorna400(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodGet, "/fiscal/dimob/abc/download", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-fisc-dl")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — ano não numérico → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de IssueNfse ─────────────────────────────────────────────────────

func TestFiscalIssueNfse_SemTenantRetorna403(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/nfse", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalIssueNfse_BodyInvalidoRetorna400(t *testing.T) {
	// Arrange — campos obrigatórios faltando → 400
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	body, _ := json.Marshal(map[string]any{})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/nfse", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-nfse-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GenerateInformes ───────────────────────────────────────────────

func TestFiscalGenerateInformes_SemTenantRetorna403(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/informes/generate", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalGenerateInformes_BodyInvalidoRetorna400(t *testing.T) {
	// Arrange — ano faltando → 400
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	body, _ := json.Marshal(map[string]any{})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/informes/generate", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-inf-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de DownloadInformePDF ────────────────────────────────────────────

func TestFiscalDownloadInformePDF_SemTenantRetorna403(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodGet, "/fiscal/informes/inf-1/pdf", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalDownloadInformePDF_NaoEncontradoRetorna404(t *testing.T) {
	// Arrange — informe não encontrado → 404
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodGet, "/fiscal/informes/inf-nao-existe/pdf", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-inf-2")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — getInformeByID retorna nil, nil → 404
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de ArchiveReport ──────────────────────────────────────────────────

func TestFiscalArchiveReport_SemTenantRetorna403(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/reports/rep-1/archive", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de DownloadReport ─────────────────────────────────────────────────

func TestFiscalDownloadReport_SemTenantRetorna403(t *testing.T) {
	// Arrange
	r := newFiscalHandlerRouterExtended(&fakeFiscalRepo{})
	req := httptest.NewRequest(http.MethodGet, "/fiscal/reports/rep-1/download", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
