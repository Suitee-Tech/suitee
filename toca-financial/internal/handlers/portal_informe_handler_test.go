package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeCrossRepoPortal implementa repository.CrossTenantRepository para os
// testes do PortalInformeHandler.
type fakeCrossRepoPortal struct {
	leadIDsFunc func(ctx context.Context, tenantID, accountID string) ([]string, error)
}

var _ repository.CrossTenantRepository = (*fakeCrossRepoPortal)(nil)

func (f *fakeCrossRepoPortal) LeadIDsForAccount(ctx context.Context, tenantID, accountID string) ([]string, error) {
	if f.leadIDsFunc != nil {
		return f.leadIDsFunc(ctx, tenantID, accountID)
	}
	return nil, nil
}

func (f *fakeCrossRepoPortal) PropertyOwnerTenant(_ context.Context, _ string) (string, error) {
	return "", nil
}

func (f *fakeCrossRepoPortal) ActivePartnershipBetween(_ context.Context, _, _ string) (*repository.PartnershipFinancials, error) {
	return nil, nil
}

// newPortalInformeRouter constrói um router de teste para PortalInformeHandler.
// withTenant / withAccount controlam quais valores são injetados no contexto.
func newPortalInformeRouter(
	fiscalRepo service.FiscalRepository,
	crossRepo repository.CrossTenantRepository,
	withTenant, withAccount bool,
	tenantID, accountID string,
) *gin.Engine {
	gin.SetMode(gin.TestMode)
	fiscalSvc := service.NewFiscalService(fiscalRepo)
	h := NewPortalInformeHandler(fiscalSvc, crossRepo)
	r := gin.New()
	r.Use(func(c *gin.Context) {
		ctx := c.Request.Context()
		if withTenant {
			ctx = pkgcontext.WithTenantID(ctx, tenantID)
		}
		if withAccount {
			ctx = pkgcontext.WithAccountID(ctx, accountID)
		}
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.GET("/portal/informes", h.ListMine)
	r.GET("/portal/informes/:id/pdf", h.DownloadMine)
	return r
}

// TestPortalInforme_ListMine_SemTenant verifica que ausência de tenant → 403.
func TestPortalInforme_ListMine_SemTenant(t *testing.T) {
	r := newPortalInformeRouter(
		&fakeFiscalRepo{},
		&fakeCrossRepoPortal{},
		false, false, "", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/informes", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Errorf("esperado 403, got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_ListMine_SemAccount verifica que ausência de account → 401.
func TestPortalInforme_ListMine_SemAccount(t *testing.T) {
	r := newPortalInformeRouter(
		&fakeFiscalRepo{},
		&fakeCrossRepoPortal{},
		true, false, "tenant-pi-1", "",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/informes", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("esperado 401, got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_ListMine_SemLeads verifica que account sem leads retorna 200 vazio.
func TestPortalInforme_ListMine_SemLeads(t *testing.T) {
	crossRepo := &fakeCrossRepoPortal{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{}, nil
		},
	}
	r := newPortalInformeRouter(
		&fakeFiscalRepo{},
		crossRepo,
		true, true, "tenant-pi-1", "account-123",
	)
	req := httptest.NewRequest(http.MethodGet, "/portal/informes", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200 (lista vazia), got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_ListMine_Success verifica que informes do account são retornados.
func TestPortalInforme_ListMine_Success(t *testing.T) {
	crossRepo := &fakeCrossRepoPortal{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{"lead-owner-1"}, nil
		},
	}
	repo := &fakeFiscalRepo{
		listInformesFunc: func(_ context.Context, _ string, _ int) ([]*fiscal.Informe, error) {
			return []*fiscal.Informe{
				{ID: "inf-1", OwnerID: "lead-owner-1", Year: 2023, TotalNet: 15000},
				{ID: "inf-2", OwnerID: "lead-other", Year: 2023, TotalNet: 5000},
			}, nil
		},
	}
	r := newPortalInformeRouter(repo, crossRepo, true, true, "tenant-pi-1", "account-me")
	req := httptest.NewRequest(http.MethodGet, "/portal/informes", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("esperado 200, got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_ListMine_ErroRepo verifica que falha no repositório → 500.
func TestPortalInforme_ListMine_ErroRepo(t *testing.T) {
	crossRepo := &fakeCrossRepoPortal{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{"lead-owner-1"}, nil
		},
	}
	repo := &fakeFiscalRepo{
		listInformesFunc: func(_ context.Context, _ string, _ int) ([]*fiscal.Informe, error) {
			return nil, errors.New("db error")
		},
	}
	r := newPortalInformeRouter(repo, crossRepo, true, true, "tenant-pi-1", "account-me")
	req := httptest.NewRequest(http.MethodGet, "/portal/informes", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Errorf("esperado 500, got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_DownloadMine_NaoEncontrado verifica que informe inexistente → 404.
func TestPortalInforme_DownloadMine_NaoEncontrado(t *testing.T) {
	crossRepo := &fakeCrossRepoPortal{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{"lead-owner-1"}, nil
		},
	}
	repo := &fakeFiscalRepo{
		getInformeByID: func(_ context.Context, _, _ string) (*fiscal.Informe, error) {
			return nil, nil // informe não existe
		},
	}
	r := newPortalInformeRouter(repo, crossRepo, true, true, "tenant-pi-1", "account-me")
	req := httptest.NewRequest(http.MethodGet, "/portal/informes/nonexistent-id/pdf", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Errorf("esperado 404, got %d — body: %s", w.Code, w.Body)
	}
}

// TestPortalInforme_DownloadMine_OwnerErrado verifica que informe de outro
// owner retorna 404 (não vaza existência — LGPD).
func TestPortalInforme_DownloadMine_OwnerErrado(t *testing.T) {
	crossRepo := &fakeCrossRepoPortal{
		leadIDsFunc: func(_ context.Context, _, _ string) ([]string, error) {
			return []string{"lead-mine"}, nil
		},
	}
	repo := &fakeFiscalRepo{
		getInformeByID: func(_ context.Context, _, _ string) (*fiscal.Informe, error) {
			return &fiscal.Informe{ID: "inf-other", OwnerID: "lead-other", Year: 2023}, nil
		},
	}
	r := newPortalInformeRouter(repo, crossRepo, true, true, "tenant-pi-1", "account-me")
	req := httptest.NewRequest(http.MethodGet, "/portal/informes/inf-other/pdf", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Errorf("esperado 404 (LGPD), got %d — body: %s", w.Code, w.Body)
	}
}
