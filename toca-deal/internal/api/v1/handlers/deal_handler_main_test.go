// Package handlers — testes principais do DealHandler.
//
// Cobertura alvo: Create, List, GetByID, GetByIDInternal, GetStats,
// UpdateStatus, ReconcileSigners, Delete, UpdateDueDiligence,
// BackfillChecklistDocuments e os helpers de segurança.
//
// Estratégia: fakes via structs (SEM mockgen, SEM gomock); tudo httptest.
package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	"github.com/oginoino/toca/toca-deal/internal/repositories"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

// ── Fakes de repositório ──────────────────────────────────────────────────────

// fakeDealRepo implementa deal.Repository em memória.
type fakeDealRepo struct {
	d        *deal.Deal
	err      error
	deals    []*deal.Deal
	total    int64
	stats    struct{ proposals int64; sales float64 }
	statsErr error
}

func (r *fakeDealRepo) Create(_ context.Context, d *deal.Deal) error {
	r.d = d
	return r.err
}
func (r *fakeDealRepo) GetByID(_ context.Context, _, _ string) (*deal.Deal, error) {
	return r.d, r.err
}
func (r *fakeDealRepo) GetByIDScoped(_ context.Context, _, _, _ string) (*deal.Deal, error) {
	return r.d, r.err
}
func (r *fakeDealRepo) GetByIDInTx(_ context.Context, _ *sqlx.Tx, _, _ string) (*deal.Deal, error) {
	return r.d, r.err
}
func (r *fakeDealRepo) Update(_ context.Context, d *deal.Deal) error {
	r.d = d
	return r.err
}
func (r *fakeDealRepo) UpdateIfUnchanged(_ context.Context, d *deal.Deal, _ time.Time) error {
	r.d = d
	return r.err
}
func (r *fakeDealRepo) UpdateInTx(_ context.Context, _ *sqlx.Tx, d *deal.Deal) error {
	r.d = d
	return r.err
}
func (r *fakeDealRepo) Delete(_ context.Context, _, _ string) error          { return r.err }
func (r *fakeDealRepo) DeleteScoped(_ context.Context, _, _, _ string) error  { return r.err }
func (r *fakeDealRepo) List(_ context.Context, _ string, _, _ int64) ([]*deal.Deal, int64, error) {
	return r.deals, r.total, r.err
}
func (r *fakeDealRepo) ListScoped(_ context.Context, _, _ string, _, _ int64) ([]*deal.Deal, int64, error) {
	return r.deals, r.total, r.err
}
func (r *fakeDealRepo) FindByPartyAccountID(_ context.Context, _ string) ([]*deal.Deal, error) {
	return nil, nil
}
func (r *fakeDealRepo) FindByPartyEmail(_ context.Context, _ string) ([]*deal.Deal, error) {
	return nil, nil
}
func (r *fakeDealRepo) FindByPartyLeadID(_ context.Context, _ string) ([]*deal.Deal, error) {
	return nil, nil
}
func (r *fakeDealRepo) ListByCustomerIDs(_ context.Context, _ string, _ []string, _, _ int64) ([]*deal.Deal, int64, error) {
	return r.deals, r.total, r.err
}
func (r *fakeDealRepo) ListByCustomerIDsScoped(_ context.Context, _, _ string, _ []string, _, _ int64) ([]*deal.Deal, int64, error) {
	return r.deals, r.total, r.err
}
func (r *fakeDealRepo) FindBySignerEmail(_ context.Context, _ string) ([]*deal.Deal, error) {
	return nil, nil
}
func (r *fakeDealRepo) FindBySignerIdentity(_ context.Context, _, _ string) ([]*deal.Deal, error) {
	return nil, nil
}
func (r *fakeDealRepo) GetStats(_ context.Context, _ string) (int64, float64, error) {
	return r.stats.proposals, r.stats.sales, r.statsErr
}
func (r *fakeDealRepo) GetStatsScoped(_ context.Context, _, _ string) (int64, float64, error) {
	return r.stats.proposals, r.stats.sales, r.statsErr
}
func (r *fakeDealRepo) Search(_ context.Context, _ string, _ deal.DealFilter) ([]*deal.Deal, int64, error) {
	return r.deals, r.total, r.err
}

// Compile-time: garante que fakeDealRepo satisfaz deal.Repository.
var _ deal.Repository = (*fakeDealRepo)(nil)

// fakePropertyRepo implementa service.PropertyRepository.
type fakePropertyRepo struct{}

func (f *fakePropertyRepo) GetSummaryByID(_ context.Context, _, _ string, _ deal.Type) (*portal.PropertySummary, error) {
	return &portal.PropertySummary{}, nil
}
func (f *fakePropertyRepo) ListRecommendations(_ context.Context, _ string, _ deal.Type, _ string, _ interface{}, _ int64) ([]*portal.PropertySummary, error) {
	return nil, nil
}
func (f *fakePropertyRepo) Search(_ context.Context, _ string, _ deal.Type, _ repositories.SearchParams) ([]*portal.PropertySummary, error) {
	return nil, nil
}

// fakeLeadRepo implementa service.LeadRepository.
type fakeLeadRepo struct{ err error }

func (f *fakeLeadRepo) GetInterest(_ context.Context, _, _ string) (interface{}, error) {
	return nil, nil
}
func (f *fakeLeadRepo) Exists(_ context.Context, _, _ string) (bool, error) { return true, f.err }
func (f *fakeLeadRepo) ClientLeadTenants(_ context.Context, _ string) ([]string, error) {
	return nil, nil
}

// fakeSignerSyncer implementa service.DealSignerSyncer sem chamar ContractService.
type fakeSignerSyncer struct{ err error }

func (f *fakeSignerSyncer) SyncDealSignersFromActiveContract(_ context.Context, _, _ string) error {
	return f.err
}

// fakeChecklistDocSyncer implementa service.ChecklistDocumentSyncer em memória.
type fakeChecklistDocSyncer struct{}

func (f *fakeChecklistDocSyncer) EnsureForChecklistItem(_ context.Context, _ service.ChecklistDocumentInput) (*document.Document, error) {
	return &document.Document{}, nil
}
func (f *fakeChecklistDocSyncer) PublishUploaded(_ context.Context, _ *document.Document) {}

// fakeEventBus implementa events.EventBus descartando todos os eventos.
type fakeEventBus struct{}

func (f *fakeEventBus) Publish(_ context.Context, _ events.Event) error            { return nil }
func (f *fakeEventBus) PublishReliable(_ context.Context, _ events.Event) error    { return nil }
func (f *fakeEventBus) Subscribe(_ string, _ events.EventHandler) error            { return nil }
func (f *fakeEventBus) SubscribeWithQueue(_, _ string, _ events.EventHandler) error { return nil }

// Compile-time: garante que fakeEventBus satisfaz events.EventBus.
var _ events.EventBus = (*fakeEventBus)(nil)

// fakeStorage implementa storage.Service sem operações reais.
type fakeStorage struct{}

func (f *fakeStorage) Upload(_ context.Context, _, _ string, _ string, _ io.Reader) (string, error) {
	return "", nil
}
func (f *fakeStorage) Delete(_ context.Context, _, _ string) error { return nil }
func (f *fakeStorage) GetURL(_, _ string) string { return "" }
func (f *fakeStorage) GetPresignedURL(_ context.Context, _, _ string, _ time.Duration) (string, error) {
	return "https://storage.example.com/file", nil
}
func (f *fakeStorage) GetPresignedPutURL(_ context.Context, _, _ string, _ time.Duration) (string, error) {
	return "", nil
}
func (f *fakeStorage) IsPrivate(_ string) bool { return false }
func (f *fakeStorage) Exists(_ context.Context, _, _ string) (bool, error) { return false, nil }

// Compile-time: garante que fakeStorage satisfaz storage.Service.
var _ storage.Service = (*fakeStorage)(nil)

// ── Helpers de contexto ───────────────────────────────────────────────────────

// dealCtx monta um *gin.Context com os campos mínimos de autenticação e tenant.
// Quando accountID != "", injeta também functional_role=admin para dar visão
// tenant-wide (sem isso scopedBrokerID retorna ErrNotFound).
func dealCtx(method, path, tenantID, accountID string, body []byte) (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)

	var req *http.Request
	if body != nil {
		req = httptest.NewRequest(method, path, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
	} else {
		req = httptest.NewRequest(method, path, nil)
	}

	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	if accountID != "" {
		ctx = pkgcontext.WithAccountID(ctx, accountID)
		ctx = pkgcontext.WithFunctionalRole(ctx, "admin") // visão tenant-wide
	}
	c.Request = req.WithContext(ctx)
	return c, w
}

// newTestDealService cria um DealService mínimo com o repo fake fornecido.
// Já injeta um fakeSignerSyncer para que ReconcileSigners funcione sem ContractService.
func newTestDealService(repo *fakeDealRepo) *service.DealService {
	svc := service.NewDealService(repo, &fakePropertyRepo{}, &fakeLeadRepo{}, &fakeEventBus{}, nil)
	svc.WithSignerSyncer(&fakeSignerSyncer{})
	svc.WithChecklistDocumentSync(&fakeChecklistDocSyncer{})
	return svc
}

// ── Testes: Create ────────────────────────────────────────────────────────────

func TestDealHandler_Create_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := `{"type":"SALE","property_id":"p1","owner_id":"o1","customer_id":"c1","broker_id":"b1","value":100000}`
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/deals", bytes.NewBufferString(body))
	c.Request.Header.Set("Content-Type", "application/json")
	// SEM tenant no contexto → deve retornar 403

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.Create(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_Create_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", []byte(`{"invalid json`))
	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.Create(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

func TestDealHandler_Create_CamposObrigatoriosFaltandoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	// Sem "value" obrigatório (gt=0 não atendido com 0)
	body := []byte(`{"type":"SALE","property_id":"p1","owner_id":"o1","customer_id":"c1","broker_id":"b1","value":0}`)
	c, w := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", body)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.Create(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: List ─────────────────────────────────────────────────────────────

func TestDealHandler_List_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/deals", nil)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_List_SemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/deals", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	// SEM account_id → scopedBrokerID retorna erro → 401
	c.Request = req.WithContext(ctx)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, obtido %d", w.Code)
	}
}

func TestDealHandler_List_SucessoRetornaPaginado(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals", "tenant-1", "actor-1", nil)

	repo := &fakeDealRepo{
		deals: []*deal.Deal{{ID: "deal-1"}, {ID: "deal-2"}},
		total: 2,
	}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_List_ErroServicoRetorna500(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals", "tenant-1", "actor-1", nil)

	repo := &fakeDealRepo{err: errors.New("database error")}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d", w.Code)
	}
}

func TestDealHandler_List_QueryInvalidoCreatedFromRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals?created_from=not-a-date", "tenant-1", "actor-1", nil)
	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para created_from inválido, obtido %d", w.Code)
	}
}

func TestDealHandler_List_QueryInvalidoMinValueRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals?min_value=abc", "tenant-1", "actor-1", nil)
	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.List(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para min_value inválido, obtido %d", w.Code)
	}
}

// ── Testes: GetStats ──────────────────────────────────────────────────────────

func TestDealHandler_GetStats_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/deals/stats", nil)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.GetStats(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_GetStats_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals/stats", "tenant-1", "actor-1", nil)
	repo := &fakeDealRepo{stats: struct{ proposals int64; sales float64 }{proposals: 5, sales: 1500000}}
	h := NewDealHandler(newTestDealService(repo))
	h.GetStats(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_GetStats_ErroServicoRetorna500(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals/stats", "tenant-1", "actor-1", nil)
	repo := &fakeDealRepo{statsErr: errors.New("db error")}
	h := NewDealHandler(newTestDealService(repo))
	h.GetStats(c)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d", w.Code)
	}
}

// ── Testes: GetByID ───────────────────────────────────────────────────────────

func TestDealHandler_GetByID_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/deals/deal-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.GetByID(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_GetByID_NaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals/deal-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{err: errors.New("deal not found")}
	h := NewDealHandler(newTestDealService(repo))
	h.GetByID(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d", w.Code)
	}
}

func TestDealHandler_GetByID_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals/deal-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1"}}
	h := NewDealHandler(newTestDealService(repo))
	h.GetByID(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: GetByIDInternal ───────────────────────────────────────────────────

func TestDealHandler_GetByIDInternal_SemTenantIDQueryRetorna4xx(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/internal/deals/deal-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.GetByIDInternal(c)

	// Sem tenant_id e sem credencial interna → 400 ou 401
	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 400 ou 401, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: UpdateStatus ──────────────────────────────────────────────────────

func TestDealHandler_UpdateStatus_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"status":"ACTIVE"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPatch, "/deals/deal-1/status", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateStatus(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_UpdateStatus_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPatch, "/deals/deal-1/status", "tenant-1", "actor-1", []byte(`{bad json`))
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateStatus(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

func TestDealHandler_UpdateStatus_SemStatusObrigatorioRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	// status é binding:"required" → campo vazio dispara 400
	c, w := dealCtx(http.MethodPatch, "/deals/deal-1/status", "tenant-1", "actor-1", []byte(`{"notes":"teste"}`))
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateStatus(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para status faltando, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_UpdateStatus_DealNaoEncontradoRetornaErro(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"status":"ACTIVE"}`)
	c, w := dealCtx(http.MethodPatch, "/deals/deal-1/status", "tenant-1", "actor-1", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{err: errors.New("deal not found")}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateStatus(c)

	// Deal não encontrado → 500 (InternalError)
	if w.Code < 400 {
		t.Fatalf("esperado erro 4xx ou 5xx, obtido %d", w.Code)
	}
}

// ── Testes: ReconcileSigners ──────────────────────────────────────────────────

func TestDealHandler_ReconcileSigners_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/deals/deal-1/reconcile-signers", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.ReconcileSigners(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_ReconcileSigners_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPost, "/deals/deal-1/reconcile-signers", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1"}}
	h := NewDealHandler(newTestDealService(repo))
	h.ReconcileSigners(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_ReconcileSigners_IDVazioRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPost, "/deals//reconcile-signers", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: ""}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.ReconcileSigners(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para id vazio, obtido %d", w.Code)
	}
}

// ── Testes: Delete ────────────────────────────────────────────────────────────

func TestDealHandler_Delete_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodDelete, "/deals/deal-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.Delete(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_Delete_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodDelete, "/deals/deal-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	// Repo precisa retornar um deal válido (getDealByScope antes do Delete)
	repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1"}}
	h := NewDealHandler(newTestDealService(repo))
	h.Delete(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestDealHandler_Delete_ErroServicoRetorna500(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodDelete, "/deals/deal-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	// Repo retorna erro no GetByID — handler responde 500
	repo := &fakeDealRepo{err: errors.New("cannot delete")}
	h := NewDealHandler(newTestDealService(repo))
	h.Delete(c)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, obtido %d", w.Code)
	}
}

// ── Testes: UpdateDueDiligence ────────────────────────────────────────────────

func TestDealHandler_UpdateDueDiligence_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"status":"approved"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPut, "/deals/deal-1/due-diligence", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateDueDiligence(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_UpdateDueDiligence_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPut, "/deals/deal-1/due-diligence", "tenant-1", "actor-1", []byte(`{bad`))
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateDueDiligence(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

func TestDealHandler_UpdateDueDiligence_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"status":"approved"}`)
	c, w := dealCtx(http.MethodPut, "/deals/deal-1/due-diligence", "tenant-1", "actor-1", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	// O serviço precisa encontrar uma parte primária (comprador/locatário).
	d := &deal.Deal{
		ID:       "deal-1",
		TenantID: "tenant-1",
		Type:     deal.TypeSale,
		Parties: []deal.Party{
			{ID: "party-1", Role: deal.PartyRoleBuyer, IsPrimary: true},
		},
	}
	repo := &fakeDealRepo{d: d}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdateDueDiligence(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: BackfillChecklistDocuments ───────────────────────────────────────

func TestDealHandler_BackfillChecklistDocuments_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/deals/backfill-checklist-documents", nil)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.BackfillChecklistDocuments(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_BackfillChecklistDocuments_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodPost, "/deals/backfill-checklist-documents", "tenant-1", "actor-1", nil)

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.BackfillChecklistDocuments(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: dealAttributionRequiresAuthority (helper de segurança) ──────────

func TestDealHandler_AttributionHelper_SemBrokerNaoExigeAutoridade(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	if dealAttributionRequiresAuthority(c, "") {
		t.Fatal("broker_id vazio não deve exigir autoridade")
	}
}

func TestDealHandler_AttributionHelper_MesmoActorNaoExigeAutoridade(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	if dealAttributionRequiresAuthority(c, "actor-1") {
		t.Fatal("atribuição a si mesmo não deve exigir autoridade")
	}
}

func TestDealHandler_AttributionHelper_OutroBrokerExigeAutoridade(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	if !dealAttributionRequiresAuthority(c, "outro-broker") {
		t.Fatal("atribuição a terceiro deve exigir autoridade")
	}
}

func TestDealHandler_AttributionHelper_SemActorExigeAutoridade(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	// SEM account_id no contexto
	c.Request = req.WithContext(ctx)
	if !dealAttributionRequiresAuthority(c, "broker-1") {
		t.Fatal("sem actor deve exigir autoridade")
	}
}

// ── Testes: commissionSplitExcludesResponsibleBroker ─────────────────────────

func TestDealHandler_CommissionSplit_SemParticipacaoNaoBloqueia(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	if commissionSplitExcludesResponsibleBroker(c, nil, false) {
		t.Fatal("sem participações não deve bloquear")
	}
}

func TestDealHandler_CommissionSplit_ComAutoridadeNaoBloqueia(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	items := []SetBrokerParticipationItem{
		{BrokerID: "outro", Role: deal.BrokerRoleCaptador, Percentage: 100},
	}
	if commissionSplitExcludesResponsibleBroker(c, items, true) {
		t.Fatal("com autoridade de atribuição não deve bloquear")
	}
}

func TestDealHandler_CommissionSplit_ActorForaDaDivisaoBloqueia(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	items := []SetBrokerParticipationItem{
		{BrokerID: "outro-broker", Role: deal.BrokerRoleCaptador, Percentage: 100},
	}
	if !commissionSplitExcludesResponsibleBroker(c, items, false) {
		t.Fatal("actor fora da divisão deve ser bloqueado")
	}
}

func TestDealHandler_CommissionSplit_ImobiliariaPermiteExcluirActor(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPost, "/deals", "tenant-1", "actor-1", nil)
	items := []SetBrokerParticipationItem{
		{BrokerID: "imob", Role: deal.BrokerRoleImobiliaria, Percentage: 100},
	}
	if commissionSplitExcludesResponsibleBroker(c, items, false) {
		t.Fatal("imobiliária na divisão deve permitir (não bloquear)")
	}
}

// ── Testes: participationsIncludeActorOrAgency ────────────────────────────────

func TestParticipationsIncludeActorOrAgency_Imobiliaria(t *testing.T) {
	t.Parallel()
	items := []SetBrokerParticipationItem{{BrokerID: "imob", Role: deal.BrokerRoleImobiliaria}}
	if !participationsIncludeActorOrAgency(items, "actor-1") {
		t.Fatal("imobiliária deve retornar true")
	}
}

func TestParticipationsIncludeActorOrAgency_ProprioBroker(t *testing.T) {
	t.Parallel()
	items := []SetBrokerParticipationItem{{BrokerID: "actor-1", Role: deal.BrokerRoleCaptador}}
	if !participationsIncludeActorOrAgency(items, "actor-1") {
		t.Fatal("próprio actor deve retornar true")
	}
}

func TestParticipationsIncludeActorOrAgency_NaoInclui(t *testing.T) {
	t.Parallel()
	items := []SetBrokerParticipationItem{{BrokerID: "outro", Role: deal.BrokerRoleCaptador}}
	if participationsIncludeActorOrAgency(items, "actor-1") {
		t.Fatal("actor ausente deve retornar false")
	}
}

func TestParticipationsIncludeActorOrAgency_Vazio(t *testing.T) {
	t.Parallel()
	if participationsIncludeActorOrAgency(nil, "actor-1") {
		t.Fatal("slice vazio deve retornar false")
	}
}

// ── Testes: actorCanApproveDeal ───────────────────────────────────────────────

func TestActorCanApproveDeal_SemProviderRetornaFalso(t *testing.T) {
	t.Parallel()
	c, _ := dealCtx(http.MethodPatch, "/deals/d1/status", "tenant-1", "actor-1", nil)
	if actorCanApproveDeal(c, nil) {
		t.Fatal("esperado false sem provider, obtido true")
	}
}

// ── Testes: GetAuditLog ───────────────────────────────────────────────────────

func TestDealHandler_GetAuditLog_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/deals/deal-1/audit-log", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.GetAuditLog(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestDealHandler_GetAuditLog_DealNaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/deals/deal-1/audit-log", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{err: errors.New("deal not found")}
	h := NewDealHandler(newTestDealService(repo))
	h.GetAuditLog(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: WithContractService / WithPermissionProvider ─────────────────────

func TestDealHandler_WithOptionalDeps_NaoQuebra(t *testing.T) {
	t.Parallel()
	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	// Garantia de que os setters encadeados retornam o próprio handler
	if h2 := h.WithPermissionProvider(nil); h2 == nil {
		t.Fatal("WithPermissionProvider retornou nil")
	}
}

// ── Silenciar warnings de imports usados apenas indiretamente ─────────────────

var _ = json.Marshal
var _ = time.Now
