package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
)

// fakeBrokerRepo implementa broker.Repository como fake para testes de handler.
type fakeBrokerRepo struct {
	broker.Repository
	createFunc      func(ctx context.Context, b *broker.Broker) error
	getByIDFunc     func(ctx context.Context, tenantID, id string) (*broker.Broker, error)
	updateFunc      func(ctx context.Context, b *broker.Broker) error
	deleteFunc      func(ctx context.Context, id, tenantID string) error
	searchFunc      func(ctx context.Context, tenantID string, filter broker.BrokerFilter) ([]*broker.Broker, int64, error)
	getPerformFunc  func(ctx context.Context, brokerID, tenantID string) (*broker.BrokerPerformance, error)
}

func (f *fakeBrokerRepo) Create(ctx context.Context, b *broker.Broker) error {
	return f.createFunc(ctx, b)
}
func (f *fakeBrokerRepo) GetByID(ctx context.Context, tenantID, id string) (*broker.Broker, error) {
	return f.getByIDFunc(ctx, tenantID, id)
}
func (f *fakeBrokerRepo) Update(ctx context.Context, b *broker.Broker) error {
	return f.updateFunc(ctx, b)
}
func (f *fakeBrokerRepo) Delete(ctx context.Context, id, tenantID string) error {
	return f.deleteFunc(ctx, id, tenantID)
}
func (f *fakeBrokerRepo) Search(ctx context.Context, tenantID string, filter broker.BrokerFilter) ([]*broker.Broker, int64, error) {
	return f.searchFunc(ctx, tenantID, filter)
}
func (f *fakeBrokerRepo) GetPerformance(ctx context.Context, brokerID, tenantID string) (*broker.BrokerPerformance, error) {
	return f.getPerformFunc(ctx, brokerID, tenantID)
}

// configura um gin.Engine de teste com as rotas do BrokerHandler.
func newBrokerTestRouter(repo broker.Repository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewBrokerHandler(repo)
	r.POST("/brokers", h.Create)
	r.GET("/brokers", h.List)
	r.GET("/brokers/me", h.GetMe)
	r.GET("/brokers/:id", h.GetByID)
	r.PUT("/brokers/:id", h.Update)
	r.DELETE("/brokers/:id", h.Delete)
	r.GET("/brokers/:id/performance", h.GetPerformance)
	r.PUT("/brokers/me/qualification", h.UpdateMyQualification)
	return r
}

func doRequest(r *gin.Engine, method, path string, body interface{}, tenantID, accountID string) *httptest.ResponseRecorder {
	var buf *bytes.Buffer
	if body != nil {
		b, _ := json.Marshal(body)
		buf = bytes.NewBuffer(b)
	} else {
		buf = bytes.NewBuffer(nil)
	}
	req := httptest.NewRequest(method, path, buf)
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	if accountID != "" {
		ctx = pkgcontext.WithAccountID(ctx, accountID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req.WithContext(ctx))
	return w
}

// --- Create ---

func TestBrokerCreate_Sucesso(t *testing.T) {
	repo := &fakeBrokerRepo{
		createFunc: func(_ context.Context, b *broker.Broker) error { return nil },
	}
	r := newBrokerTestRouter(repo)

	w := doRequest(r, http.MethodPost, "/brokers", map[string]interface{}{
		"name": "João Silva",
		"role": "corretor",
	}, "tenant-1", "")

	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerCreate_SemTenant_403(t *testing.T) {
	repo := &fakeBrokerRepo{}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPost, "/brokers", map[string]interface{}{
		"name": "Teste",
		"role": "corretor",
	}, "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerCreate_PayloadInvalido_400(t *testing.T) {
	repo := &fakeBrokerRepo{}
	r := newBrokerTestRouter(repo)
	// payload sem campo "name" obrigatório
	w := doRequest(r, http.MethodPost, "/brokers", map[string]interface{}{
		"role": "corretor",
	}, "tenant-1", "")
	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 4xx, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerCreate_ErroServidor_500(t *testing.T) {
	repo := &fakeBrokerRepo{
		createFunc: func(_ context.Context, b *broker.Broker) error {
			return errors.New("db offline")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPost, "/brokers", map[string]interface{}{
		"name": "Maria",
		"role": "gerente",
	}, "tenant-1", "")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d: %s", w.Code, w.Body.String())
	}
}

// --- List ---

func TestBrokerList_Sucesso(t *testing.T) {
	repo := &fakeBrokerRepo{
		searchFunc: func(_ context.Context, tenantID string, f broker.BrokerFilter) ([]*broker.Broker, int64, error) {
			return []*broker.Broker{{ID: "b1", Name: "Ana", TenantID: tenantID}}, 1, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers", nil, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerList_SemTenant_403(t *testing.T) {
	repo := &fakeBrokerRepo{}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers", nil, "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerList_Erro500(t *testing.T) {
	repo := &fakeBrokerRepo{
		searchFunc: func(_ context.Context, _ string, _ broker.BrokerFilter) ([]*broker.Broker, int64, error) {
			return nil, 0, errors.New("falha crítica")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers", nil, "tenant-1", "")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

func TestBrokerList_NotImplemented_RetornaVazio(t *testing.T) {
	repo := &fakeBrokerRepo{
		searchFunc: func(_ context.Context, _ string, _ broker.BrokerFilter) ([]*broker.Broker, int64, error) {
			// isNotImplemented verifica: "not implemented" + "postgres" + "pilot"
			return nil, 0, errors.New("not implemented: postgres pilot")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers", nil, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200 (vazio), got %d: %s", w.Code, w.Body.String())
	}
}

// --- GetByID ---

func TestBrokerGetByID_Sucesso(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID, Name: "Corretor X"}, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers/abc", nil, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerGetByID_NaoEncontrado_404(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers/nao-existe", nil, "tenant-1", "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

// --- Update ---

func TestBrokerUpdate_Sucesso(t *testing.T) {
	b := &broker.Broker{ID: "b1", TenantID: "tenant-1", Name: "Original", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
		updateFunc: func(_ context.Context, up *broker.Broker) error { return nil },
	}
	r := newBrokerTestRouter(repo)
	novoNome := "Atualizado"
	w := doRequest(r, http.MethodPut, "/brokers/b1", map[string]interface{}{
		"name": novoNome,
	}, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerUpdate_SemTenant_403(t *testing.T) {
	r := newBrokerTestRouter(&fakeBrokerRepo{})
	w := doRequest(r, http.MethodPut, "/brokers/b1", map[string]interface{}{"name": "X"}, "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerUpdate_NaoEncontrado_404(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/x", map[string]interface{}{"name": "Y"}, "tenant-1", "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

func TestBrokerUpdate_SemCampos_400(t *testing.T) {
	b := &broker.Broker{ID: "b1", TenantID: "tenant-1", Name: "X", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
	}
	r := newBrokerTestRouter(repo)
	// payload vazio — nenhum campo para atualizar
	w := doRequest(r, http.MethodPut, "/brokers/b1", map[string]interface{}{}, "tenant-1", "")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerUpdate_ErroRepo_500(t *testing.T) {
	b := &broker.Broker{ID: "b1", TenantID: "tenant-1", Name: "X", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
		updateFunc: func(_ context.Context, _ *broker.Broker) error {
			return errors.New("disco cheio")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/b1", map[string]interface{}{"name": "novo"}, "tenant-1", "")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

// --- Delete ---

func TestBrokerDelete_Sucesso(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID}, nil
		},
		deleteFunc: func(_ context.Context, id, tenantID string) error { return nil },
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodDelete, "/brokers/b1", nil, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerDelete_SemTenant_403(t *testing.T) {
	r := newBrokerTestRouter(&fakeBrokerRepo{})
	w := doRequest(r, http.MethodDelete, "/brokers/b1", nil, "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerDelete_Erro500(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID}, nil
		},
		deleteFunc: func(_ context.Context, _, _ string) error {
			return errors.New("violação de FK")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodDelete, "/brokers/b1", nil, "tenant-1", "")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

// --- GetPerformance ---

func TestBrokerGetPerformance_Sucesso(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID}, nil
		},
		getPerformFunc: func(_ context.Context, brokerID, tenantID string) (*broker.BrokerPerformance, error) {
			return &broker.BrokerPerformance{ActiveLeads: 3}, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers/b1/performance", nil, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerGetPerformance_SemTenant_403(t *testing.T) {
	r := newBrokerTestRouter(&fakeBrokerRepo{})
	w := doRequest(r, http.MethodGet, "/brokers/b1/performance", nil, "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerGetPerformance_NaoEncontrado_404(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers/x/performance", nil, "tenant-1", "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

func TestBrokerGetPerformance_Erro500(t *testing.T) {
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID}, nil
		},
		getPerformFunc: func(_ context.Context, _, _ string) (*broker.BrokerPerformance, error) {
			return nil, errors.New("timeout")
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodGet, "/brokers/b1/performance", nil, "tenant-1", "")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

// --- UpdateMyQualification ---

func TestBrokerUpdateMyQualification_Sucesso(t *testing.T) {
	b := &broker.Broker{ID: "account-1", TenantID: "tenant-1", Name: "Eu", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
		updateFunc: func(_ context.Context, _ *broker.Broker) error { return nil },
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/me/qualification", map[string]interface{}{
		"specialties": []string{"apartamentos"},
	}, "tenant-1", "account-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerUpdateMyQualification_SemTenant_403(t *testing.T) {
	r := newBrokerTestRouter(&fakeBrokerRepo{})
	w := doRequest(r, http.MethodPut, "/brokers/me/qualification",
		map[string]interface{}{"specialties": []string{"x"}}, "", "acc1")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerUpdateMyQualification_SemAccount_403(t *testing.T) {
	r := newBrokerTestRouter(&fakeBrokerRepo{})
	w := doRequest(r, http.MethodPut, "/brokers/me/qualification",
		map[string]interface{}{"specialties": []string{"x"}}, "tenant-1", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestBrokerUpdateMyQualification_SemCampos_400(t *testing.T) {
	b := &broker.Broker{ID: "acc1", TenantID: "tenant-1", Name: "X", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/me/qualification",
		map[string]interface{}{}, "tenant-1", "acc1")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, got %d: %s", w.Code, w.Body.String())
	}
}

// --- brokerLabelChanged ---

func TestBrokerLabelChanged(t *testing.T) {
	b := &broker.Broker{Name: "novo", Role: "r", Email: "e", Avatar: "a"}
	if !brokerLabelChanged("antigo", "r", "e", "a", b) {
		t.Fatal("esperado true quando Name muda")
	}
	if brokerLabelChanged("novo", "r", "e", "a", b) {
		t.Fatal("esperado false quando nada muda")
	}
	if brokerLabelChanged("x", "y", "z", "w", nil) {
		t.Fatal("nil broker deve retornar false")
	}
}

func TestBrokerCreate_ComPhoneECRECI(t *testing.T) {
	var created *broker.Broker
	repo := &fakeBrokerRepo{
		createFunc: func(_ context.Context, b *broker.Broker) error {
			created = b
			return nil
		},
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPost, "/brokers", map[string]interface{}{
		"name":  "Marina Costa",
		"role":  "corretor",
		"phone": "  11999998888  ",
		"creci": "  CRECI-SP 123456-F ",
	}, "tenant-1", "")

	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, got %d: %s", w.Code, w.Body.String())
	}
	if created == nil || created.Phone != "11999998888" || created.CRECI != "CRECI-SP 123456-F" {
		t.Fatalf("esperado phone e creci aparados no dominio, got %+v", created)
	}
	var env struct {
		Data struct {
			Phone string `json:"phone"`
			CRECI string `json:"creci"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if env.Data.Phone != "11999998888" || env.Data.CRECI != "CRECI-SP 123456-F" {
		t.Fatalf("esperado phone e creci na resposta, got %+v", env.Data)
	}
}

func TestBrokerUpdate_ComPhoneECRECI(t *testing.T) {
	b := &broker.Broker{ID: "b1", TenantID: "tenant-1", Name: "Original", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
		updateFunc: func(_ context.Context, up *broker.Broker) error { return nil },
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/b1", map[string]interface{}{
		"phone": "11988887777",
		"creci": "CRECI-RJ 98765",
	}, "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	if b.Phone != "11988887777" || b.CRECI != "CRECI-RJ 98765" {
		t.Fatalf("esperado phone e creci atualizados, got phone=%q creci=%q", b.Phone, b.CRECI)
	}
}

func TestBrokerUpdateMyQualification_ComPhoneECRECI(t *testing.T) {
	b := &broker.Broker{ID: "account-1", TenantID: "tenant-1", Name: "Eu", Role: "corretor"}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return b, nil
		},
		updateFunc: func(_ context.Context, _ *broker.Broker) error { return nil },
	}
	r := newBrokerTestRouter(repo)
	w := doRequest(r, http.MethodPut, "/brokers/me/qualification", map[string]interface{}{
		"phone": "11977776666",
		"creci": "CRECI-MG 54321",
	}, "tenant-1", "account-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	if b.Phone != "11977776666" || b.CRECI != "CRECI-MG 54321" {
		t.Fatalf("esperado phone e creci atualizados em /me/qualification, got phone=%q creci=%q", b.Phone, b.CRECI)
	}
}

func TestBrokerGetByIDInternal_RetornaPhoneECRECI(t *testing.T) {
	b := &broker.Broker{
		ID:       "b1",
		TenantID: "tenant-1",
		Name:     "Carlos",
		Email:    "carlos@toca.com",
		Phone:    "11912345678",
		CRECI:    "CRECI-SP 112233",
		Role:     "corretor",
		Active:   true,
	}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			if tenantID == "tenant-1" && id == "b1" {
				return b, nil
			}
			return nil, nil
		},
	}
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewBrokerHandler(repo)
	r.GET("/internal/brokers/:id", func(c *gin.Context) {
		c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
		h.GetByIDInternal(c)
	})

	w := doRequest(r, http.MethodGet, "/internal/brokers/b1?tenant_id=tenant-1", nil, "", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	var env struct {
		Data struct {
			Phone string `json:"phone"`
			CRECI string `json:"creci"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if env.Data.Phone != "11912345678" || env.Data.CRECI != "CRECI-SP 112233" {
		t.Fatalf("esperado phone e creci na rota interna, got %+v", env.Data)
	}
}

func TestBrokerGetMe_SucessoENotFound(t *testing.T) {
	b := &broker.Broker{
		ID:       "acc-1",
		TenantID: "tenant-1",
		Name:     "Corretor Teste",
		Phone:    "11988887777",
		CRECI:    "CRECI-SP 998877-F",
		Role:     "corretor",
		Active:   true,
	}
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			if tenantID == "tenant-1" && id == "acc-1" {
				return b, nil
			}
			return nil, sql.ErrNoRows
		},
	}
	r := newBrokerTestRouter(repo)

	w := doRequest(r, http.MethodGet, "/brokers/me", nil, "tenant-1", "acc-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	var env struct {
		Data struct {
			ID    string `json:"id"`
			Phone string `json:"phone"`
			CRECI string `json:"creci"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if env.Data.ID != "acc-1" || env.Data.Phone != "11988887777" || env.Data.CRECI != "CRECI-SP 998877-F" {
		t.Fatalf("payload inesperado em /brokers/me: %+v", env.Data)
	}

	w404 := doRequest(r, http.MethodGet, "/brokers/me", nil, "tenant-1", "other-acc")
	if w404.Code != http.StatusNotFound {
		t.Fatalf("esperado 404 para corretor ausente, got %d", w404.Code)
	}

	wOptional := doRequest(r, http.MethodGet, "/brokers/me?optional=1", nil, "tenant-1", "other-acc")
	if wOptional.Code != http.StatusOK {
		t.Fatalf("esperado 200 com ?optional=1 para corretor ausente, got %d: %s", wOptional.Code, wOptional.Body.String())
	}
	var optionalEnv struct {
		Data interface{} `json:"data"`
	}
	if err := json.Unmarshal(wOptional.Body.Bytes(), &optionalEnv); err != nil {
		t.Fatalf("unmarshal optional response: %v", err)
	}
	if optionalEnv.Data != nil {
		t.Fatalf("esperado data nil com ?optional=1 quando corretor está ausente, got %#v", optionalEnv.Data)
	}

	w403 := doRequest(r, http.MethodGet, "/brokers/me", nil, "tenant-1", "")
	if w403.Code != http.StatusForbidden {
		t.Fatalf("esperado 403 sem account, got %d", w403.Code)
	}
}

func TestBrokerUpdateMyQualification_AutoProvisionaQuandoAusente(t *testing.T) {
	var created *broker.Broker
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, sql.ErrNoRows
		},
		createFunc: func(_ context.Context, b *broker.Broker) error {
			created = b
			return nil
		},
	}
	r := newBrokerTestRouter(repo)

	w := doRequest(r, http.MethodPut, "/brokers/me/qualification", map[string]interface{}{
		"creci": "CRECI-RJ 12345-F",
		"phone": "21999998888",
	}, "tenant-1", "acc-new")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200 ao auto-provisionar qualificação, got %d: %s", w.Code, w.Body.String())
	}
	if created == nil || created.ID != "acc-new" || created.TenantID != "tenant-1" {
		t.Fatalf("registro criado inesperado: %+v", created)
	}
	if created.CRECI != "CRECI-RJ 12345-F" || created.Phone != "21999998888" {
		t.Fatalf("esperado creci e phone persistidos, got creci=%q phone=%q", created.CRECI, created.Phone)
	}
}

func TestBrokerGetMeAndUpdateQualification_DatabaseErrorDoesNotMaskAs404(t *testing.T) {
	createCalled := false
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, errors.New("dial tcp 127.0.0.1:5432: connection refused")
		},
		createFunc: func(_ context.Context, _ *broker.Broker) error {
			createCalled = true
			return nil
		},
	}
	r := newBrokerTestRouter(repo)

	wGet := doRequest(r, http.MethodGet, "/brokers/me", nil, "tenant-1", "acc-1")
	if wGet.Code != http.StatusInternalServerError {
		t.Fatalf("GET /brokers/me em erro real de banco deve retornar 500, got %d: %s", wGet.Code, wGet.Body.String())
	}

	wPut := doRequest(r, http.MethodPut, "/brokers/me/qualification", map[string]interface{}{
		"creci": "CRECI-SP 55555-F",
	}, "tenant-1", "acc-1")
	if wPut.Code != http.StatusInternalServerError {
		t.Fatalf("PUT /brokers/me/qualification em erro real de banco deve retornar 500, got %d: %s", wPut.Code, wPut.Body.String())
	}
	if createCalled {
		t.Fatal("Create não pode ser chamado quando GetByID falha com erro de banco")
	}
}
