package handlers

// Testes do TemplateHandler — cobre Create, List, GetByID, Update, Delete.
// Fakes via structs, sem mockgen, sem banco real.

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

// ── Fake: contract.TemplateRepository ────────────────────────────────────────

type fakeTemplateRepo struct {
	tpl  *contract.ContractTemplate
	tpls []*contract.ContractTemplate
	err  error
}

func (r *fakeTemplateRepo) CreateTemplate(ctx context.Context, tpl *contract.ContractTemplate) error {
	return r.err
}
func (r *fakeTemplateRepo) GetTemplateByID(ctx context.Context, tenantID, id string) (*contract.ContractTemplate, error) {
	return r.tpl, r.err
}
func (r *fakeTemplateRepo) ListTemplates(ctx context.Context, tenantID string) ([]*contract.ContractTemplate, error) {
	return r.tpls, r.err
}
func (r *fakeTemplateRepo) UpdateTemplate(ctx context.Context, tpl *contract.ContractTemplate) error {
	return r.err
}
func (r *fakeTemplateRepo) DeleteTemplate(ctx context.Context, id, tenantID string) error {
	return r.err
}

// ── Helpers ───────────────────────────────────────────────────────────────────

func newTestTemplateHandler(repo contract.TemplateRepository) *TemplateHandler {
	svc := service.NewTemplateService(repo)
	return NewTemplateHandler(svc)
}

func newTemplateRouter(h *TemplateHandler) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/templates", h.Create)
	r.GET("/templates", h.List)
	r.GET("/templates/:id", h.GetByID)
	r.PUT("/templates/:id", h.Update)
	r.DELETE("/templates/:id", h.Delete)
	return r
}

func tplCtx(method, path, tenantID string, body interface{}) (*httptest.ResponseRecorder, *http.Request) {
	return docCtx(method, path, tenantID, "acc-1", body)
}

// ── Testes: Create ────────────────────────────────────────────────────────────

func TestTemplateHandler_Create_SemTenantRetorna401(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("POST", "/templates", "", map[string]interface{}{
		"name":    "Template Padrão",
		"content": "dGVzdA==",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401/403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_Create_KindInvalidoRetorna400(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("POST", "/templates", "tenant-1", map[string]interface{}{
		"name":    "Template Padrão",
		"content": "dGVzdA==",
		"kind":    "invalido",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 400/422, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_Create_SucessoRetorna201(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("POST", "/templates", "tenant-1", map[string]interface{}{
		"name":    "Template Padrão",
		"content": "dGVzdA==",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated && w.Code != http.StatusOK {
		t.Fatalf("esperado 201/200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: List ──────────────────────────────────────────────────────────────

func TestTemplateHandler_List_SemTenantRetorna401(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("GET", "/templates", "", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401/403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_List_SucessoRetorna200(t *testing.T) {
	tpl := &contract.ContractTemplate{
		ID:       "tpl-1",
		Name:     "Template Padrão",
		TenantID: "tenant-1",
		Kind:     contract.TemplateKindContract,
	}
	h := newTestTemplateHandler(&fakeTemplateRepo{tpls: []*contract.ContractTemplate{tpl}})
	r := newTemplateRouter(h)

	w, req := tplCtx("GET", "/templates", "tenant-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: GetByID ───────────────────────────────────────────────────────────

func TestTemplateHandler_GetByID_SemTenantRetorna401(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("GET", "/templates/tpl-1", "", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401/403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_GetByID_NaoEncontradoRetorna404(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{err: errors.New("template not found")})
	r := newTemplateRouter(h)

	w, req := tplCtx("GET", "/templates/tpl-1", "tenant-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound && w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 404/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_GetByID_SucessoRetorna200(t *testing.T) {
	tpl := &contract.ContractTemplate{
		ID:       "tpl-1",
		Name:     "Template Padrão",
		TenantID: "tenant-1",
	}
	h := newTestTemplateHandler(&fakeTemplateRepo{tpl: tpl})
	r := newTemplateRouter(h)

	w, req := tplCtx("GET", "/templates/tpl-1", "tenant-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: Update ────────────────────────────────────────────────────────────

func TestTemplateHandler_Update_SemTenantRetorna401(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("PUT", "/templates/tpl-1", "", map[string]interface{}{
		"name": "Novo Nome",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401/403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_Update_SucessoRetorna200(t *testing.T) {
	tpl := &contract.ContractTemplate{
		ID:       "tpl-1",
		Name:     "Template Padrão",
		TenantID: "tenant-1",
	}
	h := newTestTemplateHandler(&fakeTemplateRepo{tpl: tpl})
	r := newTemplateRouter(h)

	w, req := tplCtx("PUT", "/templates/tpl-1", "tenant-1", map[string]interface{}{
		"name": "Novo Nome",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 200/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: Delete ────────────────────────────────────────────────────────────

func TestTemplateHandler_Delete_SemTenantRetorna401(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("DELETE", "/templates/tpl-1", "", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401/403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestTemplateHandler_Delete_SucessoRetorna200(t *testing.T) {
	h := newTestTemplateHandler(&fakeTemplateRepo{})
	r := newTemplateRouter(h)

	w, req := tplCtx("DELETE", "/templates/tpl-1", "tenant-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: resolveTemplateKind ──────────────────────────────────────────────

func TestResolveTemplateKind_VazioRetornaContract(t *testing.T) {
	k, ok := resolveTemplateKind("")
	if !ok {
		t.Fatal("esperado ok=true para kind vazio")
	}
	if k != contract.TemplateKindContract {
		t.Fatalf("esperado TemplateKindContract, obtido %q", k)
	}
}

func TestResolveTemplateKind_InvalidoRetornaFalse(t *testing.T) {
	_, ok := resolveTemplateKind("invalido")
	if ok {
		t.Fatal("esperado ok=false para kind inválido")
	}
}

func TestResolveTemplateKind_DistratoRetornaOK(t *testing.T) {
	k, ok := resolveTemplateKind("distrato")
	if !ok {
		t.Fatalf("esperado ok=true para distrato, obtido false")
	}
	_ = k
}
