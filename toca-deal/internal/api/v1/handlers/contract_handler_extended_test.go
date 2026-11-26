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
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/jmoiron/sqlx"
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

// ── errores sentinela de teste ────────────────────────────────────────────────

// errContractNotFound simula "contract not found" do repositório.
// O ContractService compara a mensagem de erro textualmente.
var errContractNotFound = contractNotFoundErr{}

type contractNotFoundErr struct{}

func (contractNotFoundErr) Error() string { return "contract not found" }
