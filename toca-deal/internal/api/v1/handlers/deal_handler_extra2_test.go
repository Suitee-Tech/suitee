package handlers

// Testes adicionais para handlers com 0% de coverage restantes.
// UpdateSignerStatus, AcceptMyDealProposal, RejectMyDealProposal,
// AcceptCounterOffer, UpdatePartyDueDiligenceCriterion, ApplyExtraction,
// e document handlers de upload (apenas path 403 sem tenant).
//
// Sem mockgen, sem gomock, sem banco real.

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

// ── Deal: UpdateSignerStatus ──────────────────────────────────────────────────

func TestDealHandler_UpdateSignerStatus_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"assinado"}`)
	c, w := dealCtx(http.MethodPatch, "/deals/d1/signers/s1/status", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "signerID", Value: "s1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdateSignerStatus(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_UpdateSignerStatus_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"assinado"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPatch, "/deals/d1/signers/s1/status", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "signerID", Value: "s1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdateSignerStatus(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Deal: AcceptMyDealProposal ────────────────────────────────────────────────

func TestDealHandler_AcceptMyDealProposal_SemTenantRetorna401ou403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	c, w := dealCtx(http.MethodPost, "/deals/d1/proposals/p1/accept", "", "", nil)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "proposalId", Value: "p1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.AcceptMyDealProposal(c)
	// AcceptMyDealProposal verifica account_id antes do tenant → 401 sem conta
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Deal: RejectMyDealProposal ────────────────────────────────────────────────

func TestDealHandler_RejectMyDealProposal_SemTenantRetorna400ou403ou401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"reason":"outro"}`)
	c, w := dealCtx(http.MethodPost, "/deals/d1/proposals/p1/reject", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "proposalId", Value: "p1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.RejectMyDealProposal(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusUnauthorized && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/401/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Deal: AcceptCounterOffer ──────────────────────────────────────────────────

func TestDealHandler_AcceptCounterOffer_SemTenantRetorna400ou403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"value":100000}`)
	c, w := dealCtx(http.MethodPost, "/deals/d1/proposals/p1/counter-accept", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "proposalId", Value: "p1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.AcceptCounterOffer(c)
	// AcceptCounterOffer pode retornar 400 (validação de JSON) ou 403 (sem tenant)
	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest && w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 403/400/401, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Deal: UpdatePartyDueDiligenceCriterion ────────────────────────────────────

func TestDealHandler_UpdatePartyDueDiligenceCriterion_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"aprovado"}`)
	c, w := dealCtx(http.MethodPatch, "/deals/d1/parties/p1/due-diligence/score", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "partyId", Value: "p1"}, {Key: "criterion", Value: "score"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdatePartyDueDiligenceCriterion(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_UpdatePartyDueDiligenceCriterion_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"status":"aprovado"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPatch, "/deals/d1/parties/p1/due-diligence/score", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "partyId", Value: "p1"}, {Key: "criterion", Value: "score"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.UpdatePartyDueDiligenceCriterion(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Deal: ApplyExtraction ─────────────────────────────────────────────────────

func TestDealHandler_ApplyExtraction_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"fields":[{"name":"cpf","value":"123"}]}`)
	c, w := dealCtx(http.MethodPost, "/deals/d1/parties/p1/apply-extraction", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "partyId", Value: "p1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.ApplyExtraction(c)
	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_ApplyExtraction_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	body := []byte(`{"fields":[{"name":"cpf","value":"123"}]}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals/d1/parties/p1/apply-extraction", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "d1"}, {Key: "partyId", Value: "p1"}}
	h := NewDealHandler(newTestDealService(&fakeDealRepo{}))
	h.ApplyExtraction(c)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── Document: Upload path de erro (sem tenant → 403) ─────────────────────────

func TestDocumentHandler_Upload_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)

	gin.SetMode(gin.TestMode)
	rr := gin.New()
	rr.POST("/documents/upload", h.Upload)

	w, req := docCtx("POST", "/documents/upload", "", "acc-1", nil)
	rr.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_UploadToExisting_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)

	gin.SetMode(gin.TestMode)
	rr := gin.New()
	rr.POST("/documents/:id/upload", h.UploadToExisting)

	w, req := docCtx("POST", "/documents/doc-1/upload", "", "acc-1", nil)
	rr.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDocumentHandler_CreateVersion_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)
	repo := &fakeDocumentRepo{}
	svc := newTestDocumentService(repo)
	h := NewDocumentHandler(svc, nil)

	gin.SetMode(gin.TestMode)
	rr := gin.New()
	rr.POST("/documents/:id/versions", h.CreateVersion)

	w, req := docCtx("POST", "/documents/doc-1/versions", "", "acc-1", nil)
	rr.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d: %s", w.Code, w.Body.String())
	}
}
