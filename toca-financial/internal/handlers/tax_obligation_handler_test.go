package handlers

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/tax_obligation"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeTaxObligationRepo implementa tax_obligation.Repository em memória.
type fakeTaxObligationRepo struct {
	items map[string]*tax_obligation.Obligation
}

func newFakeTaxObligationRepo() *fakeTaxObligationRepo {
	return &fakeTaxObligationRepo{items: map[string]*tax_obligation.Obligation{}}
}

func (r *fakeTaxObligationRepo) GetByID(_ context.Context, _, id string) (*tax_obligation.Obligation, error) {
	o, ok := r.items[id]
	if !ok {
		return nil, nil
	}
	return o, nil
}

func (r *fakeTaxObligationRepo) GetByKindCompetence(_ context.Context, _ string, _ tax_obligation.Kind, _ string) (*tax_obligation.Obligation, error) {
	return nil, nil
}

func (r *fakeTaxObligationRepo) List(_ context.Context, _ string, _ tax_obligation.ListFilter) ([]*tax_obligation.Obligation, error) {
	var out []*tax_obligation.Obligation
	for _, o := range r.items {
		out = append(out, o)
	}
	return out, nil
}

func (r *fakeTaxObligationRepo) Totals(_ context.Context, _ string, _ tax_obligation.ListFilter) (*tax_obligation.Totals, error) {
	return &tax_obligation.Totals{}, nil
}

func (r *fakeTaxObligationRepo) Create(_ context.Context, o *tax_obligation.Obligation) error {
	r.items[o.ID] = o
	return nil
}

func (r *fakeTaxObligationRepo) Update(_ context.Context, o *tax_obligation.Obligation, _ time.Time) error {
	r.items[o.ID] = o
	return nil
}

// fakeCommissionLookup satisfaz services.commissionLookup (interface interna).
// Usamos um tipo que implementa GetByID/List sem importar commission diretamente.
type fakeCommissionLookupNoop struct{}

func newTestTaxObligationRouter(repo *fakeTaxObligationRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewTaxObligationService(repo, nil)
	h := NewTaxObligationHandler(svc)
	r := gin.New()
	r.GET("/tax-obligations", h.List)
	r.GET("/tax-obligations/:id", h.Get)
	r.POST("/tax-obligations/:id/settle", h.Settle)
	r.POST("/tax-obligations/recompute", h.Recompute)
	return r
}

// TestTaxObligationList_Sucesso retorna 200 com lista (pode ser vazia).
func TestTaxObligationList_Sucesso(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/tax-obligations", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationList_ComFiltros aplica filtros de query sem errar.
func TestTaxObligationList_ComFiltros(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	url := "/tax-obligations?status=OPEN,PAID&kind=IRRF&competence=2026-01&overdue=true&due_before=2026-02-01&limit=10&offset=0"
	req := httptest.NewRequest(http.MethodGet, url, nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationList_SemTenant retorna 403.
func TestTaxObligationList_SemTenant(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/tax-obligations", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationGet_NaoEncontrado retorna 404 quando não existe.
func TestTaxObligationGet_NaoEncontrado(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/tax-obligations/nao-existe", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationGet_Sucesso retorna 200 quando existe.
func TestTaxObligationGet_Sucesso(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	o := &tax_obligation.Obligation{
		ID:       "tax-1",
		TenantID: "tenant-1",
		Kind:     tax_obligation.KindIRRF,
		Status:   tax_obligation.StatusOpen,
	}
	repo.items["tax-1"] = o

	r := newTestTaxObligationRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/tax-obligations/tax-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationGet_SemTenant retorna 403.
func TestTaxObligationGet_SemTenant(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/tax-obligations/tax-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationSettle_SemProof retorna 400 quando proof_url ausente.
func TestTaxObligationSettle_SemProof(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	body := bytes.NewBufferString(`{}`)
	req := httptest.NewRequest(http.MethodPost, "/tax-obligations/tax-1/settle", body)
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// ShouldBindJSON falha se proof_url ausente → 400 (ValidationError do handler)
	if rec.Code != http.StatusBadRequest && rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationSettle_NaoEncontrado retorna 404.
func TestTaxObligationSettle_NaoEncontrado(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	body := bytes.NewBufferString(`{"proof_url":"https://proof.example/guia.pdf"}`)
	req := httptest.NewRequest(http.MethodPost, "/tax-obligations/nao-existe/settle", body)
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationSettle_SemTenant retorna 403.
func TestTaxObligationSettle_SemTenant(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	body := bytes.NewBufferString(`{"proof_url":"https://proof.example/guia.pdf"}`)
	req := httptest.NewRequest(http.MethodPost, "/tax-obligations/tax-1/settle", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestTaxObligationRecompute_SemTenant retorna 403.
func TestTaxObligationRecompute_SemTenant(t *testing.T) {
	repo := newFakeTaxObligationRepo()
	r := newTestTaxObligationRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/tax-obligations/recompute", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}
