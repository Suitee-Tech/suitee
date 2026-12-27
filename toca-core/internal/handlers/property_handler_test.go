package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	service "github.com/oginoino/toca-core/internal/services"
	"github.com/oginoino/toca/pkg/auth"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
)

// fakePropertyService é um fake da interface PropertyService para uso nos testes.
type fakePropertyService struct {
	createErr        error
	getByIDResult         *property.Property
	getByIDErr            error
	getByIDForTenant      *property.Property
	getByIDForTenantErr   error
	lastTenantCtxOnByID   string
	getAllResult      []*property.Property
	getAllTotal       int64
	getAllErr         error
	updateErr        error
	appendImageResult *property.Property
	appendImageErr   error
	deleteErr        error
	addLeadErr       error
	removeLeadErr    error
	addBrokerErr     error
	addOwnerErr      error
	setDealErr       error
	getHistoryResult *property.PropertyHistoryResponse
	getHistoryErr    error
}

func (f *fakePropertyService) Create(ctx context.Context, p *property.Property) error {
	return f.createErr
}
func (f *fakePropertyService) GetByID(ctx context.Context, id string) (*property.Property, error) {
	return f.getByIDResult, f.getByIDErr
}
func (f *fakePropertyService) GetByIDForTenant(ctx context.Context, tenantID, id string) (*property.Property, error) {
	f.lastTenantCtxOnByID, _ = pkgctx.GetTenantID(ctx)
	return f.getByIDForTenant, f.getByIDForTenantErr
}
func (f *fakePropertyService) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	return f.getAllResult, f.getAllTotal, f.getAllErr
}
func (f *fakePropertyService) Update(ctx context.Context, p *property.Property) error {
	return f.updateErr
}
func (f *fakePropertyService) AppendImage(ctx context.Context, id string, img property.Image) (*property.Property, error) {
	return f.appendImageResult, f.appendImageErr
}
func (f *fakePropertyService) Delete(ctx context.Context, id string) error {
	return f.deleteErr
}
func (f *fakePropertyService) UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error {
	return nil
}
func (f *fakePropertyService) AddInterestedLead(ctx context.Context, propertyID, leadID, source string) error {
	return f.addLeadErr
}
func (f *fakePropertyService) RemoveInterestedLead(ctx context.Context, propertyID, leadID string) error {
	return f.removeLeadErr
}
func (f *fakePropertyService) AddCapturingBroker(ctx context.Context, propertyID string, broker property.CapturingBrokerRef) error {
	return f.addBrokerErr
}
func (f *fakePropertyService) AddOwner(ctx context.Context, propertyID string, owner property.OwnerRef) error {
	return f.addOwnerErr
}
func (f *fakePropertyService) SetActiveDeal(ctx context.Context, propertyID, dealID string) error {
	return f.setDealErr
}
func (f *fakePropertyService) GetHistory(ctx context.Context, propertyID string) (*property.PropertyHistoryResponse, error) {
	if f.getHistoryErr != nil {
		return nil, f.getHistoryErr
	}
	if f.getHistoryResult != nil {
		return f.getHistoryResult, nil
	}
	return &property.PropertyHistoryResponse{
		PropertyID:   propertyID,
		PriceHistory: []*property.PriceHistoryEntry{},
		OwnerHistory: []*property.OwnerHistoryEntry{},
	}, nil
}
func (f *fakePropertyService) TransferOwnershipFromDeal(ctx context.Context, tenantID, propertyID string, newOwners []property.OwnerRef, dealID, contractID string, at time.Time) error {
	return nil
}
func (f *fakePropertyService) SetEventBus(bus events.EventBus) {}
func (f *fakePropertyService) SetAddressProcessor(p service.AddressProcessor) {}
func (f *fakePropertyService) SetHistoryRepo(r repository.PropertyHistoryRepository) {}

// newPropertyHandlerRouter monta um router com o handler de propriedades pronto.
func newPropertyHandlerRouter(svc service.PropertyService) (*gin.Engine, *PropertyHandler) {
	gin.SetMode(gin.TestMode)
	h := NewPropertyHandler(svc, &storageMock{}, nil)
	r := gin.New()
	r.POST("/properties", h.Create)
	r.GET("/properties", h.GetAll)
	r.GET("/properties/:id/history", h.GetHistory)
	r.GET("/properties/:id", h.GetByID)
	r.PUT("/properties/:id", h.Update)
	r.DELETE("/properties/:id", h.Delete)
	r.POST("/properties/:id/interested-leads", h.AddInterestedLead)
	r.DELETE("/properties/:id/interested-leads/:leadId", h.RemoveInterestedLead)
	r.POST("/properties/:id/capturing-brokers", h.AddCapturingBroker)
	r.POST("/properties/:id/owners", h.AddOwner)
	r.PATCH("/properties/:id/active-deal", h.SetActiveDeal)
	return r, h
}

// validCreatePropertyBody retorna um JSON válido para criação de propriedade.
func validCreatePropertyBody() []byte {
	body := map[string]interface{}{
		"title":              "Apartamento Teste",
		"status":             "in_portfolio",
		"publication_status": "draft",
		"property_type":      "apartment",
		"listing_type":       "sale",
		"condition":          "used",
	}
	b, _ := json.Marshal(body)
	return b
}

// --- Create ---

func TestPropertyHandler_Create_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties", bytes.NewReader(validCreatePropertyBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Create_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para body inválido, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Create_ServiceError(t *testing.T) {
	svc := &fakePropertyService{createErr: errors.New("db down")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties", bytes.NewReader(validCreatePropertyBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Create_ExclusiveCaptureError(t *testing.T) {
	svc := &fakePropertyService{createErr: service.ErrExclusiveCaptureNotShareable}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties", bytes.NewReader(validCreatePropertyBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// Deve ser erro de validação (400)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para exclusividade inválida, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetByID ---

func TestPropertyHandler_GetByID_Success(t *testing.T) {
	svc := &fakePropertyService{getByIDResult: &property.Property{ID: "prop-1", Title: "Casa"}}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties/prop-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_GetByID_NotFound(t *testing.T) {
	svc := &fakePropertyService{getByIDErr: errors.New("property not found")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties/nao-existe", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetAll ---

func TestPropertyHandler_GetAll_Success(t *testing.T) {
	props := []*property.Property{{ID: "p1"}, {ID: "p2"}}
	svc := &fakePropertyService{getAllResult: props, getAllTotal: 2}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties?limit=10&offset=0", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_GetAll_ServiceError(t *testing.T) {
	svc := &fakePropertyService{getAllErr: errors.New("db error")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_GetAll_ComFiltros(t *testing.T) {
	svc := &fakePropertyService{getAllResult: []*property.Property{}, getAllTotal: 0}
	r, _ := newPropertyHandlerRouter(svc)

	url := "/properties?status=in_portfolio&type=apartment&listing_type=sale&min_price=100000&max_price=500000&min_bedrooms=2&min_bathrooms=1&min_area=50&max_area=200&limit=5&offset=10"
	req := httptest.NewRequest(http.MethodGet, url, nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200 com filtros, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- Update ---

func TestPropertyHandler_Update_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPut, "/properties/prop-1", bytes.NewReader(validCreatePropertyBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Update_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPut, "/properties/prop-1", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Update_ServiceError(t *testing.T) {
	svc := &fakePropertyService{updateErr: errors.New("update failed")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPut, "/properties/prop-1", bytes.NewReader(validCreatePropertyBody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- Delete ---

func TestPropertyHandler_Delete_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodDelete, "/properties/prop-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_Delete_ServiceError(t *testing.T) {
	svc := &fakePropertyService{deleteErr: errors.New("cannot delete")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodDelete, "/properties/prop-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- AddInterestedLead ---

func TestPropertyHandler_AddInterestedLead_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"lead_id":"lead-123"}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/interested-leads", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddInterestedLead_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/interested-leads", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddInterestedLead_ServiceError(t *testing.T) {
	svc := &fakePropertyService{addLeadErr: errors.New("service error")}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"lead_id":"lead-123"}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/interested-leads", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- RemoveInterestedLead ---

func TestPropertyHandler_RemoveInterestedLead_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodDelete, "/properties/prop-1/interested-leads/lead-123", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_RemoveInterestedLead_ServiceError(t *testing.T) {
	svc := &fakePropertyService{removeLeadErr: errors.New("not found")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodDelete, "/properties/prop-1/interested-leads/lead-123", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- AddCapturingBroker ---

func TestPropertyHandler_AddCapturingBroker_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"broker_id":"broker-1","role":"captador","commission_pct":5}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/capturing-brokers", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddCapturingBroker_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/capturing-brokers", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddCapturingBroker_ServiceError(t *testing.T) {
	svc := &fakePropertyService{addBrokerErr: errors.New("broker error")}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"broker_id":"broker-1","role":"captador","commission_pct":5}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/capturing-brokers", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- AddOwner ---

func TestPropertyHandler_AddOwner_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"owner_id":"owner-1","owner_type":"person","percentage":50}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/owners", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddOwner_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/owners", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_AddOwner_ServiceError(t *testing.T) {
	svc := &fakePropertyService{addOwnerErr: errors.New("owner error")}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"owner_id":"owner-1","owner_type":"person","percentage":50}`
	req := httptest.NewRequest(http.MethodPost, "/properties/prop-1/owners", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- SetActiveDeal ---

func TestPropertyHandler_SetActiveDeal_Success(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"deal_id":"deal-123"}`
	req := httptest.NewRequest(http.MethodPatch, "/properties/prop-1/active-deal", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_SetActiveDeal_BadRequest(t *testing.T) {
	svc := &fakePropertyService{}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodPatch, "/properties/prop-1/active-deal", bytes.NewBufferString(`invalid-json`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_SetActiveDeal_ServiceError(t *testing.T) {
	svc := &fakePropertyService{setDealErr: errors.New("deal error")}
	r, _ := newPropertyHandlerRouter(svc)

	body := `{"deal_id":"deal-123"}`
	req := httptest.NewRequest(http.MethodPatch, "/properties/prop-1/active-deal", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetAll com not_implemented ---

func TestPropertyHandler_GetAll_NotImplemented(t *testing.T) {
	svc := &fakePropertyService{getAllErr: errors.New("not implemented postgres pilot")}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties?limit=10&offset=0", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// isNotImplemented retorna true => resposta paginada vazia (200)
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200 (not_implemented trata como vazio), obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestPropertyHandler_GetHistory_SuccessAndNotFound(t *testing.T) {
	svc := &fakePropertyService{
		getHistoryResult: &property.PropertyHistoryResponse{
			PropertyID:   "prop-1",
			PriceHistory: []*property.PriceHistoryEntry{{ID: "ph-1", PropertyID: "prop-1", PriceKind: property.PriceKindSale, NewAmount: 550000, DeltaAmount: 50000, Currency: "BRL"}},
			OwnerHistory: []*property.OwnerHistoryEntry{{ID: "oh-1", PropertyID: "prop-1", LeadID: "owner-1", IsCurrent: true, Reason: "initial"}},
		},
	}
	r, _ := newPropertyHandlerRouter(svc)

	req := httptest.NewRequest(http.MethodGet, "/properties/prop-1/history", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
	var body struct {
		Data property.PropertyHistoryResponse `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("erro ao decodificar JSON: %v", err)
	}
	if len(body.Data.PriceHistory) != 1 || len(body.Data.OwnerHistory) != 1 {
		t.Fatalf("esperava 1 price e 1 owner entry, obteve %+v", body.Data)
	}

	svcErr := &fakePropertyService{getHistoryErr: errors.New("property not found")}
	rErr, _ := newPropertyHandlerRouter(svcErr)
	recErr := httptest.NewRecorder()
	rErr.ServeHTTP(recErr, httptest.NewRequest(http.MethodGet, "/properties/missing/history", nil))
	if recErr.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, obteve %d: %s", recErr.Code, recErr.Body.String())
	}
}

func TestPropertyHandler_GetByIDInternal_PropagatesTenantInContextForRLS(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	t.Setenv("INTERNAL_SERVICE_KEYS", "")
	auth.ReloadServiceKeyRegistry()

	svc := &fakePropertyService{
		getByIDForTenant: &property.Property{ID: "prop-1", Title: "Casa Modelo Jardins"},
	}
	gin.SetMode(gin.TestMode)
	h := NewPropertyHandler(svc, &storageMock{}, nil)
	r := gin.New()
	coreInternal := r.Group("/core/internal")
	coreInternal.Use(auth.RequireInternalKey())
	coreInternal.GET("/properties/:id", h.GetByIDInternal)

	req := httptest.NewRequest(http.MethodGet, "/core/internal/properties/prop-1?tenant_id=tenant-rls", nil)
	req.Header.Set("X-Internal-Key", "test-internal-key")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
	if svc.lastTenantCtxOnByID != "tenant-rls" {
		t.Fatalf("tenant_id no context deveria ser tenant-rls para RLS, veio %q", svc.lastTenantCtxOnByID)
	}
}

func TestPropertyHandler_InvalidBrokerOrOwnerReturns400(t *testing.T) {
	cases := []struct {
		name     string
		method   string
		path     string
		body     string
		svc      *fakePropertyService
		contains string
	}{
		{
			name:     "create invalid broker",
			method:   http.MethodPost,
			path:     "/properties",
			body:     `{"title":"Apto","status":"prospecting","publication_status":"draft","property_type":"apartment","listing_type":"rent","condition":"used","address":{"street":"Rua A","number":"1","neighborhood":"Centro","city":"SP","state":"São Paulo","state_code":"SP","postal_code":"01001000","country":"Brasil","country_code":"BR"}}`,
			svc:      &fakePropertyService{createErr: service.ErrInvalidCapturingBroker},
			contains: "corretor captador selecionado não está cadastrado",
		},
		{
			name:     "create invalid owner",
			method:   http.MethodPost,
			path:     "/properties",
			body:     `{"title":"Apto","status":"prospecting","publication_status":"draft","property_type":"apartment","listing_type":"rent","condition":"used","address":{"street":"Rua A","number":"1","neighborhood":"Centro","city":"SP","state":"São Paulo","state_code":"SP","postal_code":"01001000","country":"Brasil","country_code":"BR"}}`,
			svc:      &fakePropertyService{createErr: service.ErrInvalidOwnerLead},
			contains: "proprietário selecionado não foi encontrado",
		},
		{
			name:     "add capturing broker invalid",
			method:   http.MethodPost,
			path:     "/properties/prop-1/capturing-brokers",
			body:     `{"broker_id":"missing-broker","role":"captador"}`,
			svc:      &fakePropertyService{addBrokerErr: service.ErrInvalidCapturingBroker},
			contains: "corretor captador selecionado não está cadastrado",
		},
		{
			name:     "add owner invalid",
			method:   http.MethodPost,
			path:     "/properties/prop-1/owners",
			body:     `{"owner_id":"missing-lead","owner_type":"person"}`,
			svc:      &fakePropertyService{addOwnerErr: service.ErrInvalidOwnerLead},
			contains: "proprietário selecionado não foi encontrado",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r, _ := newPropertyHandlerRouter(tc.svc)
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), tc.contains) {
				t.Fatalf("esperava mensagem contendo %q, obteve: %s", tc.contains, rec.Body.String())
			}
		})
	}
}
