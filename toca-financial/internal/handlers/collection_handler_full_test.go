package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// collectionRepoCompleto é um fake completo implementando o mínimo necessário para
// testar os métodos Create, List, GetByID, AddAction, SetJudicial etc.
// Reutiliza collectionRepoMemoria já definida em collection_handler_update_test.go
// mas com capacidade de guardar múltiplos casos.
type collectionRepoCompleto struct {
	items map[string]*collection.Collection
}

func newCollectionRepoCompleto() *collectionRepoCompleto {
	return &collectionRepoCompleto{items: map[string]*collection.Collection{}}
}

func (r *collectionRepoCompleto) Create(_ context.Context, c *collection.Collection) error {
	r.items[c.ID] = c
	return nil
}
func (r *collectionRepoCompleto) CreateIdempotent(_ context.Context, c *collection.Collection) error {
	r.items[c.ID] = c
	return nil
}
func (r *collectionRepoCompleto) GetByID(_ context.Context, _, id string) (*collection.Collection, error) {
	c, ok := r.items[id]
	if !ok {
		return nil, Error("collection not found")
	}
	return c, nil
}
func (r *collectionRepoCompleto) Update(_ context.Context, c *collection.Collection) error {
	r.items[c.ID] = c
	return nil
}
func (r *collectionRepoCompleto) List(_ context.Context, tenantID, _ string, limit, offset int64) ([]*collection.Collection, int64, error) {
	var out []*collection.Collection
	for _, c := range r.items {
		if c.TenantID == tenantID {
			out = append(out, c)
		}
	}
	return out, int64(len(out)), nil
}
func (r *collectionRepoCompleto) AddAction(_ context.Context, _, id string, a collection.Action) error {
	c, ok := r.items[id]
	if !ok {
		return Error("collection not found")
	}
	c.Actions = append(c.Actions, a)
	return nil
}
func (r *collectionRepoCompleto) FindByChargeID(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoCompleto) FindByContract(_ context.Context, _, _ string) ([]*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoCompleto) FindActiveByDebtor(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (r *collectionRepoCompleto) GetStats(_ context.Context, _ string) (*collection.CollectionStats, error) {
	return &collection.CollectionStats{}, nil
}

// Error é um helper local para criar erros simples.
func Error(msg string) error { return errStr(msg) }

type errStr string

func (e errStr) Error() string { return string(e) }

func newTestCollectionRouter(repo *collectionRepoCompleto) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewCollectionService(repo)
	h := NewCollectionHandler(svc)
	r := gin.New()
	r.POST("/collections", h.Create)
	r.GET("/collections", h.List)
	r.GET("/collections/:id", h.GetByID)
	r.PUT("/collections/:id", h.Update)
	r.POST("/collections/:id/actions", h.AddAction)
	r.POST("/collections/:id/judicial", h.SetJudicial)
	r.GET("/collections/:id/judicial", h.GetJudicial)
	r.POST("/collections/:id/guarantee", h.ActivateGuarantee)
	r.GET("/collections/:id/guarantee", h.GetGuarantee)
	return r
}

func createCollectionBody(contractID, debtorID string) []byte {
	body, _ := json.Marshal(map[string]any{
		"contract_id":  contractID,
		"debtor_id":    debtorID,
		"debtor_name":  "João Silva",
		"total_debt":   2500.0,
		"days_overdue": 30,
		"charge_ids":   []string{},
	})
	return body
}

// TestCollectionCreate_SemTenant retorna 403.
func TestCollectionCreate_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections", bytes.NewReader(createCollectionBody("c-1", "d-1")))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionCreate_BodyInvalido retorna 400.
func TestCollectionCreate_BodyInvalido(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionCreate_Sucesso cria o caso de cobrança.
func TestCollectionCreate_Sucesso(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections", bytes.NewReader(createCollectionBody("c-1", "d-1")))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionCreate_ComIdempotencia usa header Idempotency-Key.
func TestCollectionCreate_ComIdempotencia(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/collections", bytes.NewReader(createCollectionBody("c-2", "d-2")))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "idem-coll-1")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionList_Sucesso retorna 200.
func TestCollectionList_Sucesso(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionList_SemTenant retorna 403.
func TestCollectionList_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetByID_Sucesso retorna 200.
func TestCollectionGetByID_Sucesso(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-get", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-get"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/collections/coll-get", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetByID_NaoEncontrado retorna 404.
func TestCollectionGetByID_NaoEncontrado(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/nao-existe", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetByID_SemTenant retorna 403.
func TestCollectionGetByID_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/coll-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionAddAction_Sucesso adiciona ação a um caso existente.
func TestCollectionAddAction_Sucesso(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-action", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-action"] = c

	r := newTestCollectionRouter(repo)
	body, _ := json.Marshal(map[string]any{"type": "LIGACAO", "description": "Tentativa de contato"})
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-action/actions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionAddAction_BodyInvalido retorna 400 sem campos obrigatórios.
func TestCollectionAddAction_BodyInvalido(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-action2", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-action2"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-action2/actions", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionAddAction_SemTenant retorna 403.
func TestCollectionAddAction_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	body, _ := json.Marshal(map[string]any{"type": "LIGACAO", "description": "desc"})
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-1/actions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionSetJudicial_SemTenant retorna 403.
func TestCollectionSetJudicial_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	body, _ := json.Marshal(map[string]any{"case_number": "0001", "court": "1ª Vara"})
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-1/judicial", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionSetJudicial_BodyInvalido retorna 400.
func TestCollectionSetJudicial_BodyInvalido(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-jud", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-jud"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-jud/judicial", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetJudicial_SemJudicial retorna 404 quando não há processo.
func TestCollectionGetJudicial_SemJudicial(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-nojud", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-nojud"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/collections/coll-nojud/judicial", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetJudicial_SemTenant retorna 403.
func TestCollectionGetJudicial_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/coll-1/judicial", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionActivateGuarantee_SemTenant retorna 403.
func TestCollectionActivateGuarantee_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	body, _ := json.Marshal(map[string]any{"type": "SEGURO_FIANCA", "amount": 1000.0})
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-1/guarantee", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionActivateGuarantee_BodyInvalido retorna 400.
func TestCollectionActivateGuarantee_BodyInvalido(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-gar", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-gar"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/collections/coll-gar/guarantee", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetGuarantee_SemGarantia retorna 404 quando não há garantia.
func TestCollectionGetGuarantee_SemGarantia(t *testing.T) {
	repo := newCollectionRepoCompleto()
	c := &collection.Collection{ID: "coll-nogar", TenantID: "tenant-1", ContractID: "c-1", Status: collection.StatusActive, UpdatedAt: time.Now()}
	repo.items["coll-nogar"] = c

	r := newTestCollectionRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/collections/coll-nogar/guarantee", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionGetGuarantee_SemTenant retorna 403.
func TestCollectionGetGuarantee_SemTenant(t *testing.T) {
	repo := newCollectionRepoCompleto()
	r := newTestCollectionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/collections/coll-1/guarantee", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCollectionIdempotencyKey_Header verifica leitura do header X-Idempotency-Key.
func TestCollectionIdempotencyKey_Header(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/", nil)
	c.Request.Header.Set("X-Idempotency-Key", "   key-123   ")

	got := getCollectionIdempotencyKey(c)
	if got != "key-123" {
		t.Fatalf("got %q, want key-123", got)
	}
}

// TestCollectionIdempotencyKey_NilContext retorna vazio.
func TestCollectionIdempotencyKey_NilContext(t *testing.T) {
	got := getCollectionIdempotencyKey(nil)
	if got != "" {
		t.Fatalf("got %q, want empty", got)
	}
}
