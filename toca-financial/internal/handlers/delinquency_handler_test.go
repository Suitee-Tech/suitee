package handlers

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// newDelinquencyHandlerRouter cria um roteador de testes para o DelinquencyHandler.
// Os testes aqui apenas exercitam o caminho de erro de autenticação (sem tenant → 403).
func newDelinquencyHandlerRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewDelinquencyService(nil, nil, nil, service.DefaultDelinquencyConfig())
	h := NewDelinquencyHandler(svc)
	r := gin.New()
	r.GET("/delinquency/dashboard", h.GetDashboard)
	r.GET("/delinquency/aging", h.GetAgingReport)
	r.GET("/delinquency/stats", h.GetStats)
	r.POST("/delinquency/process", h.ProcessManual)
	return r
}

// ─── Testes de GetDashboard ───────────────────────────────────────────────────

func TestDelinquencyGetDashboard_SemTenant(t *testing.T) {
	// Arrange
	r := newDelinquencyHandlerRouter()

	req := httptest.NewRequest(http.MethodGet, "/delinquency/dashboard", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de GetAgingReport ─────────────────────────────────────────────────

func TestDelinquencyGetAgingReport_SemTenant(t *testing.T) {
	// Arrange
	r := newDelinquencyHandlerRouter()

	req := httptest.NewRequest(http.MethodGet, "/delinquency/aging", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de GetStats ───────────────────────────────────────────────────────

func TestDelinquencyGetStats_SemTenant(t *testing.T) {
	// Arrange
	r := newDelinquencyHandlerRouter()

	req := httptest.NewRequest(http.MethodGet, "/delinquency/stats", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de ProcessManual ──────────────────────────────────────────────────

func TestDelinquencyProcessManual_SemTenant(t *testing.T) {
	// Arrange
	r := newDelinquencyHandlerRouter()

	req := httptest.NewRequest(http.MethodPost, "/delinquency/process", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

