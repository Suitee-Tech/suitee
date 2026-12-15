// Package handlers — testes do ContractHandler.
//
// Cobertura alvo: Create, GetByID, GetByIDInternal, ListByDeal, Update,
// Regenerate, Delete, List, SendForSignature, Sign, GetSignedFile,
// Terminate, PreviewTerminationFee, Amend, Readjust.
//
// Estratégia: fakes via structs (SEM mockgen, SEM gomock); tudo httptest.
// O ContractService tem muitas dependências — usamos fakes de repositório
// que aceitam deal.Repository e contract.Repository.
package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/auth"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"time"
)

// ── Fakes de repositório para ContractService ─────────────────────────────────

// fakeContractRepo implementa contract.Repository em memória.
type fakeContractRepo struct {
	c   *contract.Contract
	err error
	cs  []*contract.Contract
}

func (r *fakeContractRepo) Create(_ context.Context, c *contract.Contract) error {
	r.c = c
	return r.err
}
func (r *fakeContractRepo) GetByID(_ context.Context, _, _ string) (*contract.Contract, error) {
	return r.c, r.err
}
func (r *fakeContractRepo) GetByDealID(_ context.Context, _, _ string) ([]*contract.Contract, error) {
	return r.cs, r.err
}
func (r *fakeContractRepo) ListByPropertyID(_ context.Context, _ string) ([]*contract.Contract, error) {
	return nil, nil
}
func (r *fakeContractRepo) Update(_ context.Context, c *contract.Contract) error {
	r.c = c
	return r.err
}
func (r *fakeContractRepo) UpdateIfUnchanged(_ context.Context, c *contract.Contract, _ time.Time) error {
	r.c = c
	return r.err
}
func (r *fakeContractRepo) UpdateInTx(_ context.Context, _ *sqlx.Tx, c *contract.Contract) error {
	r.c = c
	return r.err
}
func (r *fakeContractRepo) Delete(_ context.Context, _, _ string) error { return r.err }
func (r *fakeContractRepo) List(_ context.Context, _ string, _ *contract.Status) ([]*contract.Contract, error) {
	return r.cs, r.err
}
func (r *fakeContractRepo) ListByPropertyAndTenant(_ context.Context, tenantID, propertyID string, status *contract.Status, contractType string) ([]*contract.Contract, error) {
	if r.err != nil {
		return nil, r.err
	}
	var out []*contract.Contract
	for _, c := range r.cs {
		if c == nil || c.TenantID != tenantID || c.PropertyID != propertyID {
			continue
		}
		if status != nil && c.Status != *status {
			continue
		}
		if contractType != "" && string(c.Type) != contractType {
			continue
		}
		out = append(out, c)
	}
	return out, nil
}
func (r *fakeContractRepo) ListAutoAdjustDue(_ context.Context, _ time.Time) ([]*contract.Contract, error) {
	return nil, nil
}
func (r *fakeContractRepo) ListMissingCRMSnapshot(_ context.Context, _ string) ([]*contract.Contract, error) {
	return nil, nil
}

// Compile-time: garante que fakeContractRepo satisfaz contract.Repository.
var _ contract.Repository = (*fakeContractRepo)(nil)

// fakeDealRepoForContract implementa deal.Repository para o ContractService.
// Reutiliza fakeDealRepo do deal_handler_main_test.go (mesmo package).

// ── Helper: cria ContractService mínimo ──────────────────────────────────────

func newTestContractService(cRepo *fakeContractRepo, dRepo *fakeDealRepo) *service.ContractService {
	return service.NewContractService(cRepo, dRepo, &fakeEventBus{}, nil)
}

// ── Helper: *gin.Context com tenant e account ─────────────────────────────────

func contractCtx(method, path, tenantID, accountID string, body []byte) (*gin.Context, *httptest.ResponseRecorder) {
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
		ctx = pkgcontext.WithFunctionalRole(ctx, "admin")
	}
	c.Request = req.WithContext(ctx)
	return c, w
}

// ── Testes: ContractHandler.Create ───────────────────────────────────────────

func TestContractHandler_Create_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"deal_id":"deal-1","type":"SALE"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Create(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Create_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodPost, "/contracts", "tenant-1", "actor-1", []byte(`{bad json`))
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Create(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.GetByID ──────────────────────────────────────────

func TestContractHandler_GetByID_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/contracts/ct-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.GetByID(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_GetByID_NaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/contracts/ct-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	cRepo := &fakeContractRepo{err: errContractNotFound}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.GetByID(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

func TestContractHandler_GetByID_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/contracts/ct-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	cRepo := &fakeContractRepo{c: &contract.Contract{ID: "ct-1", TenantID: "tenant-1"}}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.GetByID(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: ContractHandler.GetByIDInternal ───────────────────────────────────

func TestContractHandler_GetByIDInternal_SemTenantRetorna4xx(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/internal/contracts/ct-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.GetByIDInternal(c)

	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 400 ou 401, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.ListByDeal ───────────────────────────────────────

func TestContractHandler_ListByDeal_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/deals/deal-1/contracts", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.ListByDeal(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_ListByDeal_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/deals/deal-1/contracts", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	dRepo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1"}}
	cRepo := &fakeContractRepo{cs: []*contract.Contract{{ID: "ct-1"}}}
	h := NewContractHandler(newTestContractService(cRepo, dRepo))
	h.ListByDeal(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: ContractHandler.Delete ───────────────────────────────────────────

func TestContractHandler_Delete_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodDelete, "/contracts/ct-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Delete(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Delete_NaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodDelete, "/contracts/ct-1", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	cRepo := &fakeContractRepo{err: errContractNotFound}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.Delete(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: ContractHandler.List ─────────────────────────────────────────────

func TestContractHandler_List_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/contracts", nil)

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.List(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_List_SucessoRetorna200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/contracts", "tenant-1", "actor-1", nil)
	cRepo := &fakeContractRepo{cs: []*contract.Contract{{ID: "ct-1"}}}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.List(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

type fakeDealByIDRepo struct {
	fakeDealRepo
	byID map[string]*deal.Deal
}

func (r *fakeDealByIDRepo) GetByID(_ context.Context, tenantID, id string) (*deal.Deal, error) {
	if d, ok := r.byID[id]; ok && d.TenantID == tenantID {
		return d, nil
	}
	return r.d, r.err
}

func (r *fakeDealByIDRepo) GetByIDScoped(_ context.Context, tenantID, id, brokerID string) (*deal.Deal, error) {
	if d, ok := r.byID[id]; ok && d.TenantID == tenantID && d.BrokerID == brokerID {
		return d, nil
	}
	return nil, nil
}

func TestContractHandler_List_FiltersByPropertyAndEnforcesBrokerScope(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	cRepo := &fakeContractRepo{
		cs: []*contract.Contract{
			{ID: "ct-p1-mine", TenantID: "tenant-a", PropertyID: "prop-1", DealID: "deal-mine", Type: contract.TypeVenda, Status: contract.StatusSigned},
			{ID: "ct-p1-other", TenantID: "tenant-a", PropertyID: "prop-1", DealID: "deal-other", Type: contract.TypeLocacao, Status: contract.StatusSigned},
			{ID: "ct-p2-mine", TenantID: "tenant-a", PropertyID: "prop-2", DealID: "deal-mine", Type: contract.TypeVenda, Status: contract.StatusSigned},
		},
	}
	dRepo := &fakeDealByIDRepo{
		byID: map[string]*deal.Deal{
			"deal-mine":  {ID: "deal-mine", TenantID: "tenant-a", BrokerID: "broker-1"},
			"deal-other": {ID: "deal-other", TenantID: "tenant-a", BrokerID: "broker-2"},
		},
	}
	svc := service.NewContractService(cRepo, dRepo, &fakeEventBus{}, nil)
	h := NewContractHandler(svc)

	// Admin/gestor sees all property-1 contracts, never property-2.
	wAdmin := httptest.NewRecorder()
	cAdmin, _ := gin.CreateTestContext(wAdmin)
	reqAdmin := httptest.NewRequest(http.MethodGet, "/contracts?property_id=prop-1", nil)
	ctxAdmin := pkgcontext.WithTenantID(reqAdmin.Context(), "tenant-a")
	ctxAdmin = pkgcontext.WithUserPermission(ctxAdmin, "admin")
	cAdmin.Request = reqAdmin.WithContext(ctxAdmin)
	h.List(cAdmin)
	if wAdmin.Code != http.StatusOK {
		t.Fatalf("admin esperado 200, obtido %d (body: %s)", wAdmin.Code, wAdmin.Body.String())
	}
	bodyAdmin := wAdmin.Body.Bytes()
	if !bytes.Contains(bodyAdmin, []byte("ct-p1-mine")) || !bytes.Contains(bodyAdmin, []byte("ct-p1-other")) {
		t.Fatalf("admin deveria ver ambos contratos de prop-1: %s", bodyAdmin)
	}
	if bytes.Contains(bodyAdmin, []byte("ct-p2-mine")) {
		t.Fatalf("admin nao deveria ver contrato de prop-2: %s", bodyAdmin)
	}

	// Broker only sees deals/contracts in their own scope for prop-1.
	wBroker := httptest.NewRecorder()
	cBroker, _ := gin.CreateTestContext(wBroker)
	reqBroker := httptest.NewRequest(http.MethodGet, "/contracts?property_id=prop-1", nil)
	ctxBroker := pkgcontext.WithTenantID(reqBroker.Context(), "tenant-a")
	ctxBroker = pkgcontext.WithAccountID(ctxBroker, "broker-1")
	ctxBroker = pkgcontext.WithUserPermission(ctxBroker, "member")
	ctxBroker = pkgcontext.WithFunctionalRole(ctxBroker, "corretor")
	cBroker.Request = reqBroker.WithContext(ctxBroker)
	h.List(cBroker)
	if wBroker.Code != http.StatusOK {
		t.Fatalf("broker esperado 200, obtido %d (body: %s)", wBroker.Code, wBroker.Body.String())
	}
	bodyBroker := wBroker.Body.Bytes()
	if !bytes.Contains(bodyBroker, []byte("ct-p1-mine")) || bytes.Contains(bodyBroker, []byte("ct-p1-other")) {
		t.Fatalf("corretor deveria ver apenas ct-p1-mine, obtido: %s", bodyBroker)
	}
}

// ── Testes: ContractHandler.Update ───────────────────────────────────────────

func TestContractHandler_Update_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"deal_id":"deal-1"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPut, "/contracts/ct-1", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Update(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Update_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodPut, "/contracts/ct-1", "tenant-1", "actor-1", []byte(`{bad`))
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Update(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.SendForSignature ──────────────────────────────────

func TestContractHandler_SendForSignature_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"signer_auth":{}}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/send-for-signature", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.SendForSignature(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_SendForSignature_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodPost, "/contracts/ct-1/send-for-signature", "tenant-1", "actor-1", []byte(`{bad`))
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.SendForSignature(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.Sign ─────────────────────────────────────────────

func TestContractHandler_Sign_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"signatory_id":"sig-1","signature":"base64sig"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/sign", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Sign(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Sign_BodyInvalidoRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodPost, "/contracts/ct-1/sign", "tenant-1", "actor-1", []byte(`{bad`))
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Sign(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.Terminate ────────────────────────────────────────

func TestContractHandler_Terminate_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"reason":"encerramento amigável"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/terminate", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Terminate(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Terminate_SemReasonRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	// reason é binding:"required" → campo vazio dispara 400
	c, w := contractCtx(http.MethodPost, "/contracts/ct-1/terminate", "tenant-1", "actor-1", []byte(`{}`))
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Terminate(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para reason faltando, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: ContractHandler.Amend ────────────────────────────────────────────

func TestContractHandler_Amend_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"reason":"aditivo de prazo"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/amend", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Amend(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_Amend_SemReasonRetorna400(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodPost, "/contracts/ct-1/amend", "tenant-1", "actor-1", []byte(`{}`))
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Amend(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para reason faltando, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.Readjust ─────────────────────────────────────────

func TestContractHandler_Readjust_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"new_value":5000}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/readjust", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Readjust(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.Regenerate ───────────────────────────────────────

func TestContractHandler_Regenerate_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"template_id":"tpl-1"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/regenerate", bytes.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Regenerate(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

// ── Testes: ContractHandler.GetSignedFile ─────────────────────────────────────

func TestContractHandler_GetSignedFile_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/contracts/ct-1/signed-file", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.GetSignedFile(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_GetSignedFile_NaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/contracts/ct-1/signed-file", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	cRepo := &fakeContractRepo{err: errContractNotFound}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.GetSignedFile(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d (body: %s)", w.Code, w.Body.String())
	}
}

// ── Testes: ContractHandler.PreviewTerminationFee ────────────────────────────

func TestContractHandler_PreviewTerminationFee_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/contracts/ct-1/termination-fee-preview", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.PreviewTerminationFee(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d", w.Code)
	}
}

func TestContractHandler_PreviewTerminationFee_NaoEncontradoRetorna404(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := contractCtx(http.MethodGet, "/contracts/ct-1/termination-fee-preview", "tenant-1", "actor-1", nil)
	c.Params = gin.Params{{Key: "id", Value: "ct-1"}}

	cRepo := &fakeContractRepo{err: errContractNotFound}
	h := NewContractHandler(newTestContractService(cRepo, &fakeDealRepo{}))
	h.PreviewTerminationFee(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, obtido %d", w.Code)
	}
}

func TestContractHandler_Mutations_EnforceBrokerScope(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	makeHandler := func() *ContractHandler {
		cRepo := &fakeContractRepo{
			c: &contract.Contract{
				ID:       "ct-owned-by-b1",
				TenantID: "tenant-1",
				DealID:   "deal-1",
				Status:   contract.StatusDraft,
			},
		}
		dRepo := &fakeDealByIDRepo{
			byID: map[string]*deal.Deal{
				"deal-1": {ID: "deal-1", TenantID: "tenant-1", BrokerID: "broker-1"},
			},
		}
		return NewContractHandler(service.NewContractService(cRepo, dRepo, &fakeEventBus{}, nil))
	}

	cases := []struct {
		name   string
		method string
		path   string
		body   string
		call   func(h *ContractHandler, c *gin.Context)
	}{
		{"Update", http.MethodPut, "/contracts/ct-owned-by-b1", `{"deal_id":"deal-1","type":"venda"}`, (*ContractHandler).Update},
		{"Regenerate", http.MethodPost, "/contracts/ct-owned-by-b1/regenerate", `{"content":"minuta","signatories":[{"id":"s1","name":"Ana","email":"ana@t.com","role":"buyer"}],"expected_updated_at":"2026-01-01T00:00:00Z"}`, (*ContractHandler).Regenerate},
		{"Delete", http.MethodDelete, "/contracts/ct-owned-by-b1", ``, (*ContractHandler).Delete},
		{"SendForSignature", http.MethodPost, "/contracts/ct-owned-by-b1/send-for-signature", `{"signer_auth":{}}`, (*ContractHandler).SendForSignature},
		{"Terminate", http.MethodPost, "/contracts/ct-owned-by-b1/terminate", `{"reason":"distrato"}`, (*ContractHandler).Terminate},
		{"SendDistratoForSignature", http.MethodPost, "/contracts/ct-owned-by-b1/distrato/send-for-signature", `{}`, (*ContractHandler).SendDistratoForSignature},
		{"Amend", http.MethodPost, "/contracts/ct-owned-by-b1/amend", `{"reason":"prorrogacao"}`, (*ContractHandler).Amend},
		{"Readjust", http.MethodPost, "/contracts/ct-owned-by-b1/readjust", `{"new_value":3200}`, (*ContractHandler).Readjust},
	}

	for _, tc := range cases {
		t.Run(tc.name+"_foreign_broker_returns_404", func(t *testing.T) {
			h := makeHandler()
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			var req *http.Request
			if tc.body != "" {
				req = httptest.NewRequest(tc.method, tc.path, bytes.NewReader([]byte(tc.body)))
				req.Header.Set("Content-Type", "application/json")
			} else {
				req = httptest.NewRequest(tc.method, tc.path, nil)
			}
			ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
			ctx = pkgcontext.WithAccountID(ctx, "broker-other")
			ctx = pkgcontext.WithUserPermission(ctx, "member")
			ctx = pkgcontext.WithFunctionalRole(ctx, "corretor")
			c.Request = req.WithContext(ctx)
			c.Params = gin.Params{{Key: "id", Value: "ct-owned-by-b1"}}

			tc.call(h, c)
			if w.Code != http.StatusNotFound {
				t.Fatalf("%s por outro corretor deveria retornar 404, veio %d (%s)", tc.name, w.Code, w.Body.String())
			}
		})

		t.Run(tc.name+"_missing_account_fails_closed_404", func(t *testing.T) {
			h := makeHandler()
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			var req *http.Request
			if tc.body != "" {
				req = httptest.NewRequest(tc.method, tc.path, bytes.NewReader([]byte(tc.body)))
				req.Header.Set("Content-Type", "application/json")
			} else {
				req = httptest.NewRequest(tc.method, tc.path, nil)
			}
			ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
			ctx = pkgcontext.WithUserPermission(ctx, "member")
			ctx = pkgcontext.WithFunctionalRole(ctx, "corretor")
			c.Request = req.WithContext(ctx)
			c.Params = gin.Params{{Key: "id", Value: "ct-owned-by-b1"}}

			tc.call(h, c)
			if w.Code != http.StatusNotFound {
				t.Fatalf("%s sem account_id deveria falhar fechado com 404, veio %d (%s)", tc.name, w.Code, w.Body.String())
			}
		})

		t.Run(tc.name+"_owner_broker_passes_scope_check", func(t *testing.T) {
			h := makeHandler()
			w := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(w)
			var req *http.Request
			if tc.body != "" {
				req = httptest.NewRequest(tc.method, tc.path, bytes.NewReader([]byte(tc.body)))
				req.Header.Set("Content-Type", "application/json")
			} else {
				req = httptest.NewRequest(tc.method, tc.path, nil)
			}
			ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
			ctx = pkgcontext.WithAccountID(ctx, "broker-1")
			ctx = pkgcontext.WithUserPermission(ctx, "member")
			ctx = pkgcontext.WithFunctionalRole(ctx, "corretor")
			c.Request = req.WithContext(ctx)
			c.Params = gin.Params{{Key: "id", Value: "ct-owned-by-b1"}}

			tc.call(h, c)
			if w.Code == http.StatusNotFound {
				t.Fatalf("%s pelo corretor dono não deveria ser bloqueado como 404 de escopo, veio %d (%s)", tc.name, w.Code, w.Body.String())
			}
		})
	}
}

// ── errores sentinela de teste ────────────────────────────────────────────────

// errContractNotFound simula "contract not found" do repositório.
// O ContractService compara a mensagem de erro textualmente.
var errContractNotFound = contractNotFoundErr{}

type contractNotFoundErr struct{}

func (contractNotFoundErr) Error() string { return "contract not found" }

func TestContractHandler_SendDistratoForSignature_StatusAndValidation(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	t.Run("missing_tenant_returns_403", func(t *testing.T) {
		h := NewContractHandler(service.NewContractService(&fakeContractRepo{}, &fakeDealByIDRepo{}, &fakeEventBus{}, nil))
		w := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(w)
		c.Params = gin.Params{{Key: "id", Value: "ct-1"}}
		c.Request = httptest.NewRequest(http.MethodPost, "/contracts/ct-1/distrato/send-for-signature", nil)
		h.SendDistratoForSignature(c)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403, got %d", w.Code)
		}
	})

	t.Run("non_terminated_returns_400", func(t *testing.T) {
		cRepo := &fakeContractRepo{
			c: &contract.Contract{
				ID:       "ct-1",
				TenantID: "tenant-1",
				DealID:   "deal-1",
				Status:   contract.StatusActive,
			},
		}
		h := NewContractHandler(service.NewContractService(cRepo, &fakeDealByIDRepo{}, &fakeEventBus{}, nil))
		c, w := contractCtx(http.MethodPost, "/contracts/ct-1/distrato/send-for-signature", "tenant-1", "actor-1", nil)
		c.Params = gin.Params{{Key: "id", Value: "ct-1"}}
		h.SendDistratoForSignature(c)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400, got %d (%s)", w.Code, w.Body.String())
		}
	})

	t.Run("get_distrato_signed_file_without_termination_returns_404", func(t *testing.T) {
		cRepo := &fakeContractRepo{
			c: &contract.Contract{
				ID:       "ct-1",
				TenantID: "tenant-1",
				DealID:   "deal-1",
				Status:   contract.StatusActive,
			},
		}
		h := NewContractHandler(service.NewContractService(cRepo, &fakeDealByIDRepo{}, &fakeEventBus{}, nil))
		c, w := contractCtx(http.MethodGet, "/contracts/ct-1/distrato/signed-file", "tenant-1", "actor-1", nil)
		c.Params = gin.Params{{Key: "id", Value: "ct-1"}}
		h.GetDistratoSignedFile(c)
		if w.Code != http.StatusNotFound {
			t.Fatalf("expected 404, got %d", w.Code)
		}
	})
}

func TestContractHandler_ListInternal_FiltersByTypeAndYear(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", "internal-test-key")
	t.Setenv("INTERNAL_SERVICE_KEYS", "")
	auth.ReloadServiceKeyRegistry()

	cRepo := &fakeContractRepo{
		cs: []*contract.Contract{
			{ID: "sale-2025", TenantID: "t1", Type: contract.TypeVenda, Status: contract.StatusSigned, StartDate: time.Date(2025, 4, 10, 0, 0, 0, 0, time.UTC)},
			{ID: "sale-2024", TenantID: "t1", Type: contract.TypeVenda, Status: contract.StatusSigned, StartDate: time.Date(2024, 4, 10, 0, 0, 0, 0, time.UTC)},
			{ID: "rent-2025", TenantID: "t1", Type: contract.TypeLocacao, Status: contract.StatusActive, StartDate: time.Date(2025, 1, 5, 0, 0, 0, 0, time.UTC)},
		},
	}
	h := NewContractHandler(service.NewContractService(cRepo, &fakeDealByIDRepo{}, &fakeEventBus{}, nil))

	r := gin.New()
	r.GET("/api/v1/deal/internal/contracts", auth.RequireInternalKey(), h.ListInternal)

	req := httptest.NewRequest(http.MethodGet, "/api/v1/deal/internal/contracts?tenant_id=t1&type=venda&year=2025&status=SIGNED", nil)
	req.Header.Set("X-Internal-Key", "internal-test-key")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", w.Code, w.Body.String())
	}
	var payload struct {
		Data []contract.Contract `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if len(payload.Data) != 1 || payload.Data[0].ID != "sale-2025" {
		t.Fatalf("expected [sale-2025], got %+v", payload.Data)
	}
	if strings.Contains(w.Body.String(), "rent-2025") {
		t.Fatalf("rental contract should not be returned for type=venda")
	}
}
