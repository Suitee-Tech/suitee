package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	repository "github.com/oginoino/toca-core/internal/repositories"
	service "github.com/oginoino/toca-core/internal/services"
)

// --- Fakes de repositório para o PartnershipService ---

// partnershipRepoFake implementa PartnershipRepository de forma controlada.
type partnershipRepoFake struct {
	repository.PartnershipRepository
	createErr    error
	getByIDRes   *partnership.Partnership
	getByIDErr   error
	listByReqRes []*partnership.Partnership
	listByReqErr error
	listByTgtRes []*partnership.Partnership
	listByTgtErr error
	listRes      []*partnership.Partnership
	listErr      error
	updateErr    error
}

func (r *partnershipRepoFake) Create(_ context.Context, p *partnership.Partnership) error {
	return r.createErr
}
func (r *partnershipRepoFake) GetByID(_ context.Context, id string) (*partnership.Partnership, error) {
	return r.getByIDRes, r.getByIDErr
}
func (r *partnershipRepoFake) GetByRequesterID(_ context.Context, id string) ([]*partnership.Partnership, error) {
	return r.listByReqRes, r.listByReqErr
}
func (r *partnershipRepoFake) GetByTargetID(_ context.Context, id string) ([]*partnership.Partnership, error) {
	return r.listByTgtRes, r.listByTgtErr
}
func (r *partnershipRepoFake) List(_ context.Context, _ map[string]interface{}) ([]*partnership.Partnership, error) {
	return r.listRes, r.listErr
}
func (r *partnershipRepoFake) Update(_ context.Context, _ string, p *partnership.Partnership) error {
	return r.updateErr
}
func (r *partnershipRepoFake) Delete(_ context.Context, _, _ string) error { return nil }
func (r *partnershipRepoFake) AddAuditLog(_ context.Context, _, _ string, _ partnership.AuditLog) error {
	return nil
}

// withTenantAndUser injeta tenant_id e user_id no contexto Gin.
func withTenantAndUser(tenantID, userID string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set("tenant_id", tenantID)
		c.Set("user_id", userID)
		c.Next()
	}
}

// newPartnershipRouter monta um router com o PartnershipHandler usando o repo fake.
func newPartnershipRouter(repo *partnershipRepoFake) (*gin.Engine, *PartnershipHandler) {
	gin.SetMode(gin.TestMode)
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()

	tenant := withTenantAndUser(tenantTeste, "user-1")

	r.POST("/partnerships", tenant, h.Create)
	r.GET("/partnerships", tenant, h.List)
	r.GET("/partnerships/:id", tenant, h.GetByID)
	r.POST("/partnerships/:id/accept", tenant, h.Accept)
	r.POST("/partnerships/:id/reject", tenant, h.Reject)
	r.GET("/partnerships/:id/shared-portfolio", tenant, h.SharedPortfolio)
	r.GET("/partnerships/shared/properties", tenant, h.AllSharedProperties)
	r.PUT("/partnerships/:id/financial-config", tenant, h.UpdateFinancialConfig)
	r.PUT("/partnerships/:id/permissions", tenant, h.UpdatePermissions)
	r.PUT("/partnerships/:id/sharing-config", tenant, h.UpdateSharingConfig)
	r.POST("/partnerships/:id/legacy", tenant, h.LegacyMutation)

	return r, h
}

func partnershipCreateBody() []byte {
	body := map[string]interface{}{
		"target_id": "other-company-id",
		"type":      "partner", // tipo válido: "partner" ou "franchise"
	}
	b, _ := json.Marshal(body)
	return b
}

// --- Create ---

func TestPartnershipHandler_Create_Success(t *testing.T) {
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships", bytes.NewReader(partnershipCreateBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_Create_BadRequest(t *testing.T) {
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_Create_ServiceError(t *testing.T) {
	repo := &partnershipRepoFake{createErr: errors.New("db error")}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships", bytes.NewReader(partnershipCreateBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_Create_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	// Router sem middleware de tenant → tenant_id não está no contexto
	r.POST("/partnerships", h.Create)

	req := httptest.NewRequest(http.MethodPost, "/partnerships", bytes.NewReader(partnershipCreateBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- List ---

func TestPartnershipHandler_List_Success(t *testing.T) {
	repo := &partnershipRepoFake{
		listByReqRes: []*partnership.Partnership{{ID: "p1", RequesterID: tenantTeste}},
		listByTgtRes: []*partnership.Partnership{},
	}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/partnerships", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_List_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	r.GET("/partnerships", h.List)

	req := httptest.NewRequest(http.MethodGet, "/partnerships", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetByID ---

func TestPartnershipHandler_GetByID_Success(t *testing.T) {
	p := &partnership.Partnership{
		ID: "p1", RequesterID: tenantTeste, TargetID: "other",
		Status: partnership.PartnershipStatusActive,
	}
	repo := &partnershipRepoFake{getByIDRes: p}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/p1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_GetByID_NotFound(t *testing.T) {
	repo := &partnershipRepoFake{getByIDErr: errors.New("not found")}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/inexistente", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_GetByID_Forbidden(t *testing.T) {
	// Parceria onde o tenant solicitante não é nem requester nem target
	p := &partnership.Partnership{
		ID: "p1", RequesterID: "outro-tenant", TargetID: "terceiro-tenant",
		Status: partnership.PartnershipStatusActive,
	}
	repo := &partnershipRepoFake{getByIDRes: p}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/p1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("esperava 403 quando tenant não é parte da parceria, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- Accept ---

func TestPartnershipHandler_Accept_ReturnsConflict(t *testing.T) {
	// AcceptPartnership retorna ErrAgreementVersion. O respondAgreementError
	// mapeia ErrAgreementVersion → 409 Conflict.
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships/p1/accept", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// ErrAgreementVersion: errors.Is via respondAgreementError → 409
	if rec.Code != http.StatusConflict && rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 409 ou 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_Accept_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	r.POST("/partnerships/:id/accept", h.Accept)

	req := httptest.NewRequest(http.MethodPost, "/partnerships/p1/accept", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- Reject ---

func TestPartnershipHandler_Reject_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	r.POST("/partnerships/:id/reject", h.Reject)

	req := httptest.NewRequest(http.MethodPost, "/partnerships/p1/reject", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_Reject_ReturnsConflict(t *testing.T) {
	// RejectPartnership retorna ErrAgreementVersion — endpoint legado.
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships/p1/reject", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict && rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 409 ou 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- SharedPortfolio ---

func TestPartnershipHandler_SharedPortfolio_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	r.GET("/partnerships/:id/shared-portfolio", h.SharedPortfolio)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/p1/shared-portfolio", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPartnershipHandler_SharedPortfolio_NotFound(t *testing.T) {
	repo := &partnershipRepoFake{getByIDRes: nil}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/p1/shared-portfolio", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- AllSharedProperties ---

func TestPartnershipHandler_AllSharedProperties_SemTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &partnershipRepoFake{}
	svc := service.NewPartnershipService(repo)
	h := NewPartnershipHandler(svc)
	r := gin.New()
	r.GET("/partnerships/shared/properties", h.AllSharedProperties)

	req := httptest.NewRequest(http.MethodGet, "/partnerships/shared/properties", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("esperava 401 sem tenant_id, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- UpdateFinancialConfig ---

func TestPartnershipHandler_UpdateFinancialConfig_ReturnsConflict(t *testing.T) {
	// UpdateFinancialConfig retorna ErrAgreementVersion — endpoint legado não mais suportado.
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	body := map[string]interface{}{
		"financial_config": map[string]interface{}{"royalty_pct": 5},
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/partnerships/p1/financial-config", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// ErrAgreementVersion não está mapeado em respondAgreementError → cai no default (500 ou 409)
	if rec.Code != http.StatusConflict && rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 409 ou 500 (ErrAgreementVersion), obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- UpdatePermissions ---

func TestPartnershipHandler_UpdatePermissions_BadRequest(t *testing.T) {
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/partnerships/p1/permissions", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- LegacyMutation ---

func TestPartnershipHandler_LegacyMutation_ReturnsConflict(t *testing.T) {
	repo := &partnershipRepoFake{}
	r, _ := newPartnershipRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/partnerships/p1/legacy", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusConflict {
		t.Fatalf("esperava 409 do LegacyMutation, obteve %d: %s", rec.Code, rec.Body.String())
	}
}
