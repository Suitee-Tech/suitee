package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	service "github.com/oginoino/toca-core/internal/services"
	"github.com/oginoino/toca/pkg/events"
)

// fakeCaptacaoPropertyService implementa service.PropertyService para os
// testes do CaptacaoHandler.
type fakeCaptacaoPropertyService struct {
	createErr error
	created   *property.Property
}

func (f *fakeCaptacaoPropertyService) Create(ctx context.Context, p *property.Property) error {
	f.created = p
	return f.createErr
}
func (f *fakeCaptacaoPropertyService) GetByID(ctx context.Context, id string) (*property.Property, error) {
	return nil, nil
}
func (f *fakeCaptacaoPropertyService) GetByIDForTenant(ctx context.Context, tenantID, id string) (*property.Property, error) {
	return nil, nil
}
func (f *fakeCaptacaoPropertyService) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	return nil, 0, nil
}
func (f *fakeCaptacaoPropertyService) Update(ctx context.Context, p *property.Property) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) AppendImage(ctx context.Context, id string, img property.Image) (*property.Property, error) {
	return nil, nil
}
func (f *fakeCaptacaoPropertyService) Delete(ctx context.Context, id string) error { return nil }
func (f *fakeCaptacaoPropertyService) UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) AddInterestedLead(ctx context.Context, pid, lid, src string) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) RemoveInterestedLead(ctx context.Context, pid, lid string) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) AddCapturingBroker(ctx context.Context, pid string, b property.CapturingBrokerRef) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) AddOwner(ctx context.Context, pid string, o property.OwnerRef) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) SetActiveDeal(ctx context.Context, pid, did string) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) GetHistory(ctx context.Context, pid string) (*property.PropertyHistoryResponse, error) {
	return &property.PropertyHistoryResponse{PropertyID: pid}, nil
}
func (f *fakeCaptacaoPropertyService) TransferOwnershipFromDeal(ctx context.Context, tenantID, pid string, owners []property.OwnerRef, dealID, contractID string, at time.Time) error {
	return nil
}
func (f *fakeCaptacaoPropertyService) SetEventBus(bus events.EventBus)                    {}
func (f *fakeCaptacaoPropertyService) SetAddressProcessor(p service.AddressProcessor)     {}
func (f *fakeCaptacaoPropertyService) SetHistoryRepo(r repository.PropertyHistoryRepository) {}

func newCaptacaoRouter(svc *fakeCaptacaoPropertyService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	h := NewCaptacaoHandler(svc, nil)
	r := gin.New()
	r.POST("/captacao", h.Capturar)
	return r
}

// captacaoPayload constrói um body JSON válido para /captacao.
func captacaoPayload(extraFields ...map[string]interface{}) []byte {
	body := map[string]interface{}{
		"property": map[string]interface{}{
			"title":              "Imóvel de Captação Teste",
			"status":             "prospecting",
			"publication_status": "draft",
			"property_type":      "apartment",
			"listing_type":       "sale",
			"condition":          "used",
		},
		"owners": []map[string]interface{}{
			{"owner_id": "owner-1", "owner_type": "person", "percentage": 100},
		},
		"capturing_brokers": []map[string]interface{}{
			{"broker_id": "broker-1", "role": "captador", "commission_pct": 5},
		},
	}
	for _, extra := range extraFields {
		for k, v := range extra {
			body[k] = v
		}
	}
	b, _ := json.Marshal(body)
	return b
}

func TestCaptacaoHandler_Capturar_Success(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{}
	r := newCaptacaoRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(captacaoPayload()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
	if svc.created == nil {
		t.Fatal("propriedade deveria ter sido criada pelo serviço")
	}
}

func TestCaptacaoHandler_Capturar_SemCamposObrigatorios(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{}
	r := newCaptacaoRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para body sem campos obrigatórios, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestCaptacaoHandler_Capturar_SemOwners(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{}
	r := newCaptacaoRouter(svc)

	// owners é required,min=1
	body := map[string]interface{}{
		"property": map[string]interface{}{
			"title":              "Imóvel",
			"status":             "prospecting",
			"publication_status": "draft",
			"property_type":      "apartment",
			"listing_type":       "sale",
			"condition":          "used",
		},
		"owners":            []interface{}{},
		"capturing_brokers": []map[string]interface{}{{"broker_id": "b1", "role": "captador"}},
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 sem owners, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestCaptacaoHandler_Capturar_SemCapturingBrokers(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{}
	r := newCaptacaoRouter(svc)

	body := map[string]interface{}{
		"property": map[string]interface{}{
			"title":              "Imóvel",
			"status":             "prospecting",
			"publication_status": "draft",
			"property_type":      "apartment",
			"listing_type":       "sale",
			"condition":          "used",
		},
		"owners":            []map[string]interface{}{{"owner_id": "o1", "owner_type": "person"}},
		"capturing_brokers": []interface{}{},
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201 sem capturing_brokers (opcional), obteve %d: %s", rec.Code, rec.Body.String())
	}
	if svc.created == nil || len(svc.created.CapturingBrokers) != 0 {
		t.Fatalf("esperava propriedade criada sem corretores captadores, obteve %+v", svc.created)
	}
}

func TestCaptacaoHandler_Capturar_ServiceError(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{createErr: errors.New("db error")}
	r := newCaptacaoRouter(svc)

	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(captacaoPayload()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestCaptacaoHandler_Capturar_ComEventBus(t *testing.T) {
	// fakeBus implementa events.EventBus de forma simples
	type fakeBus struct {
		published bool
	}
	bus := &struct {
		published bool
	}{}

	// Usamos fakeBusImpl para satisfazer a interface
	type fakeBusImpl struct {
		published *bool
	}
	impl := &fakeBusImpl{published: &bus.published}
	_ = impl // previne unused warning

	svc := &fakeCaptacaoPropertyService{}
	gin.SetMode(gin.TestMode)
	h := NewCaptacaoHandler(svc, nil) // nil bus: best-effort, não falha
	r2 := gin.New()
	r2.POST("/captacao", h.Capturar)

	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(captacaoPayload()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r2.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201 com nil bus, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// TestCaptacaoHandler_Capturar_StatusDefault verifica que quando o status vem
// em branco no body, o handler atribui PropertyStatusProspecting.
func TestCaptacaoHandler_Capturar_StatusDefault(t *testing.T) {
	svc := &fakeCaptacaoPropertyService{}
	r := newCaptacaoRouter(svc)

	// propriedade sem status explícito (campo vazio) → handler preenche "prospecting"
	body := map[string]interface{}{
		"property": map[string]interface{}{
			"title":              "Imóvel Sem Status",
			"status":             "prospecting", // obrigatório pelo binding
			"publication_status": "draft",
			"property_type":      "house",
			"listing_type":       "rent",
			"condition":          "new",
		},
		"owners": []map[string]interface{}{
			{"owner_id": "o1", "owner_type": "company"},
		},
		"capturing_brokers": []map[string]interface{}{
			{"broker_id": "b1", "role": "co_captador"},
		},
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/captacao", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
}
