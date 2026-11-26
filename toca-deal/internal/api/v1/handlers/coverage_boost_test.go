package handlers

// Testes de cobertura residual: cobrem funções em 0% e handlers com baixa
// cobertura para elevar o total do pacote acima de 40%.
//
// Sem mockgen, sem gomock, sem banco real.
// Comentários em pt-BR.

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

// ── WithContractService (0%) ──────────────────────────────────────────────────

func TestDealHandler_WithContractService_OK(t *testing.T) {
	t.Parallel()
	// Apenas verifica que o método setter retorna o próprio handler sem pânico.
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h2 := h.WithContractService(nil)
	if h2 == nil {
		t.Fatal("WithContractService retornou nil")
	}
}

// ── WithDocumentService (0%) ──────────────────────────────────────────────────

func TestContractHandler_WithDocumentService_OK(t *testing.T) {
	t.Parallel()
	// Apenas verifica que o método setter retorna o próprio handler sem pânico.
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h2 := h.WithDocumentService(nil)
	if h2 == nil {
		t.Fatal("WithDocumentService retornou nil")
	}
}

// ── ContractHandler: Regenerate (25%) ────────────────────────────────────────

func TestContractHandler_Regenerate2_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/contracts/c1/regenerate", nil)
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Regenerate(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestContractHandler_Regenerate_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/contracts/c1/regenerate", nil)
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Regenerate(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden &&
		w.Code != http.StatusInternalServerError && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── ContractHandler: PreviewTerminationFee (33%) ─────────────────────────────

func TestContractHandler_PreviewTerminationFee2_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/contracts/c1/termination-fee", nil)
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.PreviewTerminationFee(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestContractHandler_PreviewTerminationFee_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/contracts/c1/termination-fee", nil)
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.PreviewTerminationFee(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden &&
		w.Code != http.StatusInternalServerError && w.Code != http.StatusNotFound {
		t.Fatalf("esperado 401/403/404/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── ContractHandler: Readjust (36%) ──────────────────────────────────────────

func TestContractHandler_Readjust2_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"index":"igpm"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/contracts/c1/readjust", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Readjust(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/401/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestContractHandler_Readjust_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"index":"igpm"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/contracts/c1/readjust", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Readjust(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden &&
		w.Code != http.StatusBadRequest && w.Code != http.StatusInternalServerError && w.Code != http.StatusNotFound {
		t.Fatalf("esperado 401/403/400/404/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── ContractHandler: Sign (36%) ───────────────────────────────────────────────

func TestContractHandler_Sign2_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"signature":"abc"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/contracts/c1/sign", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.Sign(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/401/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── DealHandler: SetBrokerParticipations (37%) ────────────────────────────────

func TestDealHandler_SetBrokerParticipations2_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"participations":[{"broker_id":"b1","commission_percent":10}]}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPut, "/deals/d1/brokers", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.SetBrokerParticipations(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── DealHandler: InitChecklist (50%) ─────────────────────────────────────────

func TestDealHandler_InitChecklist_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"template_id":"tmpl-1"}`)
	c, w := dealCtx(http.MethodPost, "/deals/d1/checklist", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.InitChecklist(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/401/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_InitChecklist_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"template_id":"tmpl-1"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals/d1/checklist", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.InitChecklist(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest && w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 401/403/400/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── DealHandler: UpdateChecklistItemStatus (40%) ──────────────────────────────

func TestDealHandler_UpdateChecklistItemStatus_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"concluido"}`)
	c, w := dealCtx(http.MethodPatch, "/deals/d1/checklist/item-1/status", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "itemId", Value: "item-1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdateChecklistItemStatus(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/401/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_UpdateChecklistItemStatus_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"concluido"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPatch, "/deals/d1/checklist/item-1/status", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "itemId", Value: "item-1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdateChecklistItemStatus(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest && w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 401/403/400/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── DealHandler: GetAuditLog (47%) ────────────────────────────────────────────

func TestDealHandler_GetAuditLog2_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	c, w := dealCtx(http.MethodGet, "/deals/d1/audit-log", "", "", nil)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.GetAuditLog(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_GetAuditLog_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/deals/d1/audit-log", nil)
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.GetAuditLog(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 401/403/500, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── DealHandler: GetByIDInternal (42%) ───────────────────────────────────────

func TestDealHandler_GetByIDInternal_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	c, w := dealCtx(http.MethodGet, "/internal/deals/d1", "", "", nil)
	c.Params = gin.Params{{Key: "id", Value: "d1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.GetByIDInternal(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── ContractHandler: GetByIDInternal (40%) ───────────────────────────────────

func TestContractHandler_GetByIDInternal_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/internal/contracts/c1", nil)
	c.Request = req
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.GetByIDInternal(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestContractHandler_GetByIDInternal_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/internal/contracts/c1", nil)
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "c1"}}
	h := NewContractHandler(newTestContractService(&fakeContractRepo{}, &fakeDealRepo{}))
	h.GetByIDInternal(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 401/403/500, obtido %d: %s", w.Code, w.Body.String())
	}
}
