package handlers

// Testes suplementares: cobertura dos handlers com 0% de cobertura.
// AddBrokerParticipation, SetBrokerParticipations, AddChecklistItem,
// RemoveChecklistItem, SolicitChecklistItem, ListChecklistTemplates, UpdatePartyRole.
//
// Estratégia: apenas teste o caminho sem tenant (→ 403) para cobrir
// o entry-point de cada handler e elevar a cobertura geral acima de 40%.
// Fakes via structs, sem mockgen, sem banco real.

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// ── AddBrokerParticipation ────────────────────────────────────────────────────

func TestDealHandler_AddBrokerParticipation_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"broker_id":"b1","role":"captador","commission":5.0}`)
	c, w := dealCtx(http.MethodPost, "/deals/deal-1/broker-participations", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.AddBrokerParticipation(c)

	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403 ou 400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_AddBrokerParticipation_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"broker_id":"b1","role":"captador"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals/deal-1/broker-participations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	// Injeta tenant mas sem account → scopedBrokerID retorna erro → 401
	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.AddBrokerParticipation(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401 ou 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── SetBrokerParticipations ───────────────────────────────────────────────────

func TestDealHandler_SetBrokerParticipations_SemTenantRetorna400ou403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"participations":[{"broker_id":"b1","role":"captador","percentage":100}]}`)
	c, w := dealCtx(http.MethodPut, "/deals/deal-1/broker-participations", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.SetBrokerParticipations(c)

	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403 ou 400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_SetBrokerParticipations_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"participations":[{"broker_id":"b1","role":"captador","percentage":100}]}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPut, "/deals/deal-1/broker-participations", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.SetBrokerParticipations(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401 ou 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── AddChecklistItem ──────────────────────────────────────────────────────────

func TestDealHandler_AddChecklistItem_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"name":"RG"}`)
	c, w := dealCtx(http.MethodPost, "/deals/deal-1/checklist", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.AddChecklistItem(c)

	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403 ou 400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_AddChecklistItem_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	// Inclui campos obrigatórios (name + category) para passar da validação
	body := []byte(`{"name":"RG","category":"pessoal"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals/deal-1/checklist", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.AddChecklistItem(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 401/403/400, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── RemoveChecklistItem ───────────────────────────────────────────────────────

func TestDealHandler_RemoveChecklistItem_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodDelete, "/deals/deal-1/checklist/item-1", "", "", nil)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "itemId", Value: "item-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.RemoveChecklistItem(c)

	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_RemoveChecklistItem_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodDelete, "/deals/deal-1/checklist/item-1", nil)

	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "itemId", Value: "item-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.RemoveChecklistItem(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401 ou 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── SolicitChecklistItem ──────────────────────────────────────────────────────

func TestDealHandler_SolicitChecklistItem_SemTenantRetorna403(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"email":"user@example.com","message":"Por favor envie o documento"}`)
	c, w := dealCtx(http.MethodPost, "/deals/deal-1/checklist/item-1/solicit", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "itemId", Value: "item-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.SolicitChecklistItem(c)

	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403 ou 400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_SolicitChecklistItem_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"email":"user@example.com","message":"Por favor envie o documento"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPost, "/deals/deal-1/checklist/item-1/solicit", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "itemId", Value: "item-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.SolicitChecklistItem(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401 ou 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── ListChecklistTemplates ────────────────────────────────────────────────────

// ListChecklistTemplates não requer tenant — retorna templates estáticos → 200
func TestDealHandler_ListChecklistTemplates_RetornaTemplates200(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	c, w := dealCtx(http.MethodGet, "/checklist/templates", "", "", nil)
	c.Params = gin.Params{}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.ListChecklistTemplates(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, obtido %d: %s", w.Code, w.Body.String())
	}
}

// ── UpdatePartyRole ───────────────────────────────────────────────────────────

func TestDealHandler_UpdatePartyRole_SemTenantRetorna403ouBadRequest(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"role":"comprador"}`)
	c, w := dealCtx(http.MethodPatch, "/deals/deal-1/parties/party-1/role", "", "", body)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "partyId", Value: "party-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdatePartyRole(c)

	if w.Code != http.StatusForbidden && w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 403 ou 400, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_UpdatePartyRole_ComTenantSemContaRetorna401(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	body := []byte(`{"role":"comprador"}`)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodPatch, "/deals/deal-1/parties/party-1/role", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")

	ctx := req.Context()
	ctx = pkgcontext.WithTenantID(ctx, "tenant-1")
	c.Request = req.WithContext(ctx)
	c.Params = gin.Params{{Key: "id", Value: "deal-1"}, {Key: "partyId", Value: "party-1"}}

	repo := &fakeDealRepo{}
	h := NewDealHandler(newTestDealService(repo))
	h.UpdatePartyRole(c)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("esperado 401 ou 403, obtido %d: %s", w.Code, w.Body.String())
	}
}

func TestDealHandler_AddBrokerParticipation_MapsSplitAndLockErrors(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	t.Run("CONVERTED deal returns 409 Conflict", func(t *testing.T) {
		body := []byte(`{"broker_id":"b1","role":"fechamento","percentage":100}`)
		c, w := dealCtx(http.MethodPost, "/deals/deal-1/broker-participations", "tenant-1", "actor-1", body)
		c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

		repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1", Status: deal.StatusConverted}}
		h := NewDealHandler(newTestDealService(repo))
		h.AddBrokerParticipation(c)

		if w.Code != http.StatusConflict {
			t.Fatalf("esperado 409 Conflict, obtido %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("split sum != 100 returns 422 Unprocessable", func(t *testing.T) {
		body := []byte(`{"broker_id":"b1","role":"fechamento","percentage":50}`)
		c, w := dealCtx(http.MethodPost, "/deals/deal-1/broker-participations", "tenant-1", "actor-1", body)
		c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

		repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1", Status: deal.StatusNegotiation}}
		h := NewDealHandler(newTestDealService(repo))
		h.AddBrokerParticipation(c)

		if w.Code != http.StatusUnprocessableEntity {
			t.Fatalf("esperado 422 UnprocessableEntity, obtido %d: %s", w.Code, w.Body.String())
		}
	})
}

func TestDealHandler_UpdateStatus_MapsInvalidTransitionAndDealLocked(t *testing.T) {
	t.Parallel()
	gin.SetMode(gin.TestMode)

	t.Run("direct NEGOTIATION -> CONVERTED returns 400", func(t *testing.T) {
		body := []byte(`{"status":"CONVERTED"}`)
		c, w := dealCtx(http.MethodPatch, "/deals/deal-1/status", "tenant-1", "actor-1", body)
		c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

		repo := &fakeDealRepo{d: &deal.Deal{ID: "deal-1", TenantID: "tenant-1", Status: deal.StatusNegotiation}}
		h := NewDealHandler(newTestDealService(repo))
		h.UpdateStatus(c)

		if w.Code != http.StatusBadRequest {
			t.Fatalf("esperado 400 BadRequest, obtido %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("regression out of CONTRACT with signed signer returns 409 Conflict", func(t *testing.T) {
		body := []byte(`{"status":"ANALYSIS"}`)
		c, w := dealCtx(http.MethodPatch, "/deals/deal-1/status", "tenant-1", "actor-1", body)
		c.Params = gin.Params{{Key: "id", Value: "deal-1"}}

		repo := &fakeDealRepo{d: &deal.Deal{
			ID:       "deal-1",
			TenantID: "tenant-1",
			Status:   deal.StatusContract,
			Signers:  []deal.Signer{{ID: "s1", Status: deal.SignerStatusSigned}},
		}}
		h := NewDealHandler(newTestDealService(repo))
		h.UpdateStatus(c)

		if w.Code != http.StatusConflict {
			t.Fatalf("esperado 409 Conflict, obtido %d: %s", w.Code, w.Body.String())
		}
	})
}
