package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/report"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeReconciliationRepo implementa service.ReconciliationRepository para testes,
// sem gomock/mockgen.
type fakeReconciliationRepo struct {
	runFunc func(ctx context.Context, tenantID string) (*report.ReconciliationReport, error)
}

var _ service.ReconciliationRepository = (*fakeReconciliationRepo)(nil)

func (f *fakeReconciliationRepo) Run(ctx context.Context, tenantID string) (*report.ReconciliationReport, error) {
	if f.runFunc != nil {
		return f.runFunc(ctx, tenantID)
	}
	return &report.ReconciliationReport{}, nil
}

// newReconciliationRouter cria um router de teste para o ReconciliationHandler.
// withTenant=false omite o middleware de tenant (simula ausência de autenticação).
func newReconciliationRouter(repo service.ReconciliationRepository, withTenant bool) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewReconciliationService(repo)
	h := NewReconciliationHandler(svc)
	r := gin.New()
	if withTenant {
		r.Use(func(c *gin.Context) {
			ctx := pkgcontext.WithTenantID(c.Request.Context(), "tenant-rec-1")
			c.Request = c.Request.WithContext(ctx)
			c.Next()
		})
	}
	r.GET("/reconciliation", h.Run)
	return r
}

// TestReconciliation_Success verifica que Run retorna 200 com um relatório válido.
func TestReconciliation_Success(t *testing.T) {
	repo := &fakeReconciliationRepo{
		runFunc: func(_ context.Context, tenantID string) (*report.ReconciliationReport, error) {
			if tenantID != "tenant-rec-1" {
				t.Errorf("tenantID inesperado: %q", tenantID)
			}
			return &report.ReconciliationReport{}, nil
		},
	}
	r := newReconciliationRouter(repo, true)
	req := httptest.NewRequest(http.MethodGet, "/reconciliation", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestReconciliation_SemTenant verifica que a ausência de tenant retorna 403.
func TestReconciliation_SemTenant(t *testing.T) {
	r := newReconciliationRouter(&fakeReconciliationRepo{}, false)
	req := httptest.NewRequest(http.MethodGet, "/reconciliation", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}

// TestReconciliation_ErroInterno verifica que falha no serviço retorna 500.
func TestReconciliation_ErroInterno(t *testing.T) {
	repo := &fakeReconciliationRepo{
		runFunc: func(_ context.Context, _ string) (*report.ReconciliationReport, error) {
			return nil, errors.New("db timeout")
		},
	}
	r := newReconciliationRouter(repo, true)
	req := httptest.NewRequest(http.MethodGet, "/reconciliation", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Errorf("esperado 500, got %d — body: %s", w.Code, w.Body)
	}
}
