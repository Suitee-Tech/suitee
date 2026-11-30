package handlers

// Testes do DocumentHandler — cobertura dos caminhos principais:
// Create, GetByID, Update, Delete, List, Search, KnownTags,
// GetExtraction, ReExtract, ListByContract, ListByDeal, ListByEntity,
// BackfillSignedPDFs, applyAnalysisReference — incluindo 403, 400, 404 e 200/201.
//
// Padrão: fakes via struct, sem mockgen/gomock, sem banco real.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

// ── Fake: document.RepositoryInterface ───────────────────────────────────────

type fakeDocumentRepo struct {
	doc  *document.Document
	docs []*document.Document
	tags []string
	err  error
}

func (r *fakeDocumentRepo) Create(ctx context.Context, d *document.Document) error {
	return r.err
}
func (r *fakeDocumentRepo) GetByID(ctx context.Context, tenantID, id string) (*document.Document, error) {
	return r.doc, r.err
}
func (r *fakeDocumentRepo) Update(ctx context.Context, d *document.Document) error {
	return r.err
}
func (r *fakeDocumentRepo) Delete(ctx context.Context, id, tenantID string) error {
	return r.err
}
func (r *fakeDocumentRepo) ListByContract(ctx context.Context, contractID, tenantID string) ([]*document.Document, error) {
	return r.docs, r.err
}
func (r *fakeDocumentRepo) ListByEntity(ctx context.Context, entityID string, entityType document.EntityType, tenantID string) ([]*document.Document, error) {
	return r.docs, r.err
}
func (r *fakeDocumentRepo) List(ctx context.Context, tenantID string, filters document.ListFilters) ([]*document.Document, int64, error) {
	return r.docs, int64(len(r.docs)), r.err
}
func (r *fakeDocumentRepo) Search(ctx context.Context, tenantID, query string, limit, offset int64) ([]*document.Document, int64, error) {
	return r.docs, int64(len(r.docs)), r.err
}
func (r *fakeDocumentRepo) DistinctTags(ctx context.Context, tenantID string) ([]string, error) {
	return r.tags, r.err
}

// ── Fake: storage.Service ────────────────────────────────────────────────────

type fakeDocStorage struct {
	url string
	err error
}

func (s *fakeDocStorage) Upload(ctx context.Context, bucket, filename, contentType string, content io.Reader) (string, error) {
	return s.url, s.err
}
func (s *fakeDocStorage) Delete(ctx context.Context, bucket, filename string) error {
	return s.err
}
func (s *fakeDocStorage) GetURL(bucket, filename string) string {
	return s.url
}
func (s *fakeDocStorage) GetPresignedURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	return s.url, s.err
}
func (s *fakeDocStorage) GetPresignedPutURL(ctx context.Context, bucket, filename string, expiry time.Duration) (string, error) {
	return s.url, s.err
}
func (s *fakeDocStorage) IsPrivate(bucket string) bool { return false }
func (s *fakeDocStorage) Exists(_ context.Context, _, _ string) (bool, error) {
	return true, s.err
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// newTestDocumentService cria um DocumentService com o fakeDocumentRepo injetado.
func newTestDocumentService(repo document.RepositoryInterface) *service.DocumentService {
	stor := &fakeDocStorage{url: "https://storage.example.com/file.pdf"}
	return service.NewDocumentService(repo, stor)
}

// docCtx cria uma requisição com contexto de tenant + account + role de admin.
func docCtx(method, path, tenantID, accountID string, body interface{}) (*httptest.ResponseRecorder, *http.Request) {
	var bodyReader io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		bodyReader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, bodyReader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	if accountID != "" {
		ctx = pkgcontext.WithAccountID(ctx, accountID)
	}
	ctx = pkgcontext.WithFunctionalRole(ctx, "admin")
	req = req.WithContext(ctx)
	return httptest.NewRecorder(), req
}

// newDocRouter monta um router Gin com o DocumentHandler.
func newDocRouter(h *DocumentHandler) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.POST("/documents", h.Create)
	r.GET("/documents/:id", h.GetByID)
	r.PUT("/documents/:id", h.Update)
	r.DELETE("/documents/:id", h.Delete)
	r.GET("/documents", h.List)
	r.GET("/documents/search", h.Search)
	r.GET("/documents/tags", h.KnownTags)
	r.GET("/documents/:id/extraction", h.GetExtraction)
	r.POST("/documents/:id/reextract", h.ReExtract)
	r.GET("/contracts/:id/documents", h.ListByContract)
	r.GET("/deals/:id/documents", h.ListByDeal)
	r.GET("/entities/:entityType/:entityId/documents", h.ListByEntity)
	r.POST("/documents/backfill-signed", h.BackfillSignedPDFs)
	return r
}

// ── Testes: Create ────────────────────────────────────────────────────────────

func TestDocumentHandler_Create_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents", "", "acc-1", map[string]interface{}{
		"name":      "contrato.pdf",
		"category":  "contrato",
		"file_type": "application/pdf",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Create_BodyInvalidoRetorna400(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	// Envia JSON sem campos obrigatórios (name, category, file_type)
	w, req := docCtx("POST", "/documents", "tenant-1", "acc-1", map[string]interface{}{})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 400 ou 422, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Create_SucessoRetorna201(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents", "tenant-1", "acc-1", map[string]interface{}{
		"name":      "contrato.pdf",
		"category":  "contrato",
		"file_type": "application/pdf",
		"file_size": 1024,
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Create_ErroServicoRetorna500(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("db error")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents", "tenant-1", "acc-1", map[string]interface{}{
		"name":      "laudo.pdf",
		"category":  "contrato",
		"file_type": "application/pdf",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: GetByID ───────────────────────────────────────────────────────────

func TestDocumentHandler_GetByID_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_GetByID_NaoEncontradoRetorna404(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("document not found")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_GetByID_SucessoRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	doc.ID = "doc-1"
	repo := &fakeDocumentRepo{doc: doc}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: Update ────────────────────────────────────────────────────────────

func TestDocumentHandler_Update_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("PUT", "/documents/doc-1", "", "acc-1", map[string]interface{}{
		"name": "novo-nome.pdf",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_Update_NaoEncontradoRetorna404(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("document not found")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("PUT", "/documents/doc-1", "tenant-1", "acc-1", map[string]interface{}{
		"name": "novo-nome.pdf",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Update_SucessoRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	doc.ID = "doc-1"
	repo := &fakeDocumentRepo{doc: doc}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("PUT", "/documents/doc-1", "tenant-1", "acc-1", map[string]interface{}{
		"name": "novo-nome.pdf",
	})
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: Delete ────────────────────────────────────────────────────────────

func TestDocumentHandler_Delete_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("DELETE", "/documents/doc-1", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_Delete_SucessoRetorna200(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("DELETE", "/documents/doc-1", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Delete_ErroServicoRetorna500(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("delete failed")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("DELETE", "/documents/doc-1", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: List ──────────────────────────────────────────────────────────────

func TestDocumentHandler_List_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_List_SucessoRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_List_PorContractIDRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents?contract_id=ctr-1", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_List_PorEntityIDDealAdminRetorna200(t *testing.T) {
	doc := document.New("laudo.pdf", "laudo", "application/pdf", 2048, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	// dealChecker nil → canAccessDeal retorna true (comportamento defensivo para admin)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents?entity_id=deal-1&entity_type=deal", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_List_ErroServicoRetorna500(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("db error")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: Search ────────────────────────────────────────────────────────────

func TestDocumentHandler_Search_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/search?q=contrato", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_Search_SemQueryRetorna400(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/search", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 400/422, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_Search_SucessoRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/search?q=contrato", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: KnownTags ─────────────────────────────────────────────────────────

func TestDocumentHandler_KnownTags_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/tags", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_KnownTags_SucessoRetorna200(t *testing.T) {
	repo := &fakeDocumentRepo{tags: []string{"assinado", "laudo", "comprovante"}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/tags", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_KnownTags_ErroServicoRetorna500(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("db error")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/tags", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: GetExtraction ─────────────────────────────────────────────────────

func TestDocumentHandler_GetExtraction_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1/extraction", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_GetExtraction_NaoEncontradoRetorna404(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("document not found")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1/extraction", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_GetExtraction_SucessoRetorna200(t *testing.T) {
	doc := document.New("laudo.pdf", "laudo", "application/pdf", 1024, "acc-1", "tenant-1")
	doc.ID = "doc-1"
	doc.ExtractionStatus = document.ExtractionCompleted
	repo := &fakeDocumentRepo{doc: doc}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/documents/doc-1/extraction", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: ReExtract ─────────────────────────────────────────────────────────

func TestDocumentHandler_ReExtract_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents/doc-1/reextract", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_ReExtract_SucessoRetorna200(t *testing.T) {
	doc := document.New("laudo.pdf", "laudo", "application/pdf", 1024, "acc-1", "tenant-1")
	doc.ID = "doc-1"
	repo := &fakeDocumentRepo{doc: doc}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents/doc-1/reextract", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: ListByContract ────────────────────────────────────────────────────

func TestDocumentHandler_ListByContract_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/contracts/ctr-1/documents", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_ListByContract_SucessoRetorna200(t *testing.T) {
	doc := document.New("contrato.pdf", "contrato", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/contracts/ctr-1/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_ListByContract_ErroServicoRetorna500(t *testing.T) {
	repo := &fakeDocumentRepo{err: errors.New("db error")}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/contracts/ctr-1/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: ListByDeal ────────────────────────────────────────────────────────

func TestDocumentHandler_ListByDeal_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/deals/deal-1/documents", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_ListByDeal_SucessoAdminRetorna200(t *testing.T) {
	doc := document.New("laudo.pdf", "laudo", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	// dealChecker nil → canAccessDeal retorna true (admin path)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/deals/deal-1/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: ListByEntity ──────────────────────────────────────────────────────

func TestDocumentHandler_ListByEntity_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/entities/contract/ctr-1/documents", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_ListByEntity_SucessoRetorna200(t *testing.T) {
	doc := document.New("laudo.pdf", "laudo", "application/pdf", 1024, "acc-1", "tenant-1")
	repo := &fakeDocumentRepo{docs: []*document.Document{doc}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("GET", "/entities/contract/ctr-1/documents", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: BackfillSignedPDFs ────────────────────────────────────────────────

func TestDocumentHandler_BackfillSignedPDFs_SemTenantRetorna403(t *testing.T) {
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents/backfill-signed", "", "acc-1", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDocumentHandler_BackfillSignedPDFs_SemContractLookupRetorna500(t *testing.T) {
	// BackfillSignedPDFs requer ContractLookup wired; sem ele retorna 500.
	repo := &fakeDocumentRepo{docs: []*document.Document{}}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)
	r := newDocRouter(h)

	w, req := docCtx("POST", "/documents/backfill-signed", "tenant-1", "acc-1", nil)
	r.ServeHTTP(w, req)

	// Sem ContractLookup wired o serviço retorna erro de configuração → 500
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Testes: applyAnalysisReference (helper interno) ──────────────────────────

func TestApplyAnalysisReference_CamposVaziosOK(t *testing.T) {
	d := document.New("doc.pdf", "contrato", "application/pdf", 100, "acc", "tenant")
	err := applyAnalysisReference(d, "", "")
	if err != nil {
		t.Fatalf("esperado nil, obtido: %v", err)
	}
}

func TestApplyAnalysisReference_SemEntityAnalysisRetornaErro(t *testing.T) {
	d := document.New("doc.pdf", "contrato", "application/pdf", 100, "acc", "tenant")
	err := applyAnalysisReference(d, "party-1", "score")
	if err == nil || !strings.Contains(err.Error(), "analysis entity link") {
		t.Fatalf("esperado erro de entity link, obtido: %v", err)
	}
}

func TestApplyAnalysisReference_CriterionInvalidoRetornaErro(t *testing.T) {
	d := document.New("doc.pdf", "contrato", "application/pdf", 100, "acc", "tenant")
	d.LinkToEntity("entity-1", document.EntityAnalysis)
	err := applyAnalysisReference(d, "party-1", "invalido")
	if err == nil || !strings.Contains(err.Error(), "analysis_criterion must be") {
		t.Fatalf("esperado erro de criterion inválido, obtido: %v", err)
	}
}

func TestApplyAnalysisReference_CriterionValidoOK(t *testing.T) {
	d := document.New("doc.pdf", "contrato", "application/pdf", 100, "acc", "tenant")
	d.LinkToEntity("entity-1", document.EntityAnalysis)
	err := applyAnalysisReference(d, "party-1", document.AnalysisCriterionScore)
	if err != nil {
		t.Fatalf("esperado nil, obtido: %v", err)
	}
	if d.AnalysisPartyID != "party-1" {
		t.Fatalf("esperado party-1, obtido: %s", d.AnalysisPartyID)
	}
}
