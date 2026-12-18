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
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/toca-crm/internal/service"
)

// internalLeadRepo implementa lead.Repository para testes do LeadInternalHandler.
type internalLeadRepo struct {
	lead.Repository
	getByPhoneFunc           func(ctx context.Context, tenantID, phone string) (*lead.Lead, error)
	getByEmailFunc           func(ctx context.Context, tenantID, email string) (*lead.Lead, error)
	getByIDFunc              func(ctx context.Context, tenantID, id string) (*lead.Lead, error)
	getByIDForTenantSvcFunc  func(ctx context.Context, tenantID, id string) (*lead.Lead, error)
	createFunc               func(ctx context.Context, l *lead.Lead) error
	patchFunc                func(ctx context.Context, leadID, tenantID string, expected *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error)
}

func (r *internalLeadRepo) GetByPhone(ctx context.Context, tenantID, phone string) (*lead.Lead, error) {
	if r.getByPhoneFunc != nil {
		return r.getByPhoneFunc(ctx, tenantID, phone)
	}
	return nil, nil
}

func (r *internalLeadRepo) GetByEmail(ctx context.Context, tenantID, email string) (*lead.Lead, error) {
	if r.getByEmailFunc != nil {
		return r.getByEmailFunc(ctx, tenantID, email)
	}
	return nil, nil
}

func (r *internalLeadRepo) GetByID(ctx context.Context, tenantID, id string) (*lead.Lead, error) {
	if r.getByIDFunc != nil {
		return r.getByIDFunc(ctx, tenantID, id)
	}
	return nil, nil
}

func (r *internalLeadRepo) GetByIDForTenantService(ctx context.Context, tenantID, id string) (*lead.Lead, error) {
	if r.getByIDForTenantSvcFunc != nil {
		return r.getByIDForTenantSvcFunc(ctx, tenantID, id)
	}
	return nil, nil
}

func (r *internalLeadRepo) Create(ctx context.Context, l *lead.Lead) error {
	if r.createFunc != nil {
		return r.createFunc(ctx, l)
	}
	return nil
}

func (r *internalLeadRepo) Patch(ctx context.Context, leadID, tenantID string, expected *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
	if r.patchFunc != nil {
		return r.patchFunc(ctx, leadID, tenantID, expected, updates)
	}
	return &lead.Lead{}, false, nil
}

// newInternalRouter monta um router para o LeadInternalHandler.
// Simula autenticação por chave de serviço setando CtxInternalAuthKind=service.
func newInternalRouter(repo lead.Repository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewLeadService(repo, nil, nil, nil, nil, nil)
	h := NewLeadInternalHandler(svc, nil)

	r := gin.New()

	// Middleware fake que simula a chave de serviço com tenant explícito
	injectServiceAuth := func(tenantID string) gin.HandlerFunc {
		return func(c *gin.Context) {
			if tenantID != "" {
				c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
				c.Set(pkgAuth.CtxInternalAllowedScope, []string{tenantID})
			}
			c.Next()
		}
	}
	_ = injectServiceAuth

	r.GET("/internal/leads", func(c *gin.Context) {
		tenantID := c.Query("tenant_id")
		if tenantID != "" {
			c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
			c.Set(pkgAuth.CtxInternalAllowedScope, []string{tenantID})
		}
		h.FindByPhoneInternal(c)
	})

	r.POST("/internal/leads", func(c *gin.Context) {
		tenantID := c.Query("tenant_id")
		if tenantID == "" {
			tenantID = c.GetHeader("X-Tenant-Id")
		}
		if tenantID != "" {
			c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
			c.Set(pkgAuth.CtxInternalAllowedScope, []string{tenantID})
		}
		h.CreateInternal(c)
	})

	r.PATCH("/internal/leads/:id/status", func(c *gin.Context) {
		tenantID := c.Query("tenant_id")
		if tenantID != "" {
			c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
			c.Set(pkgAuth.CtxInternalAllowedScope, []string{tenantID})
		}
		h.UpdateStatusInternal(c)
	})

	return r
}

// --- FindByPhoneInternal ---

func TestFindByPhoneInternal_SemTenantNaAuth_422(t *testing.T) {
	repo := &internalLeadRepo{}
	r := newInternalRouter(repo)
	// Sem CtxInternalAuthKind → ResolveTenantForInternalRequest retorna erro
	req := httptest.NewRequest(http.MethodGet, "/internal/leads?phone=11999990000", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	// Sem auth kind, ResolveTenantForInternalRequest retorna ErrInternalTenantRequired ou Unauthorized
	if w.Code == http.StatusOK {
		t.Fatalf("não deveria retornar 200 sem autenticação: %s", w.Body.String())
	}
}

func TestFindByPhoneInternal_SemPhone_400(t *testing.T) {
	repo := &internalLeadRepo{}
	r := newInternalRouter(repo)
	// tenant_id presente (autenticação OK), mas sem phone
	req := httptest.NewRequest(http.MethodGet, "/internal/leads?tenant_id=tenant-1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 4xx sem phone, got %d: %s", w.Code, w.Body.String())
	}
}

func TestFindByPhoneInternal_NaoEncontrado_404(t *testing.T) {
	repo := &internalLeadRepo{
		getByPhoneFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, nil
		},
	}
	r := newInternalRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/internal/leads?tenant_id=tenant-1&phone=11999990000", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d: %s", w.Code, w.Body.String())
	}
}

func TestFindByPhoneInternal_Sucesso(t *testing.T) {
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", Phone: "11999990000"}
	repo := &internalLeadRepo{
		getByPhoneFunc: func(_ context.Context, tenantID, phone string) (*lead.Lead, error) {
			return l, nil
		},
	}
	r := newInternalRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/internal/leads?tenant_id=tenant-1&phone=11999990000", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

// --- CreateInternal ---

func doInternalPost(r *gin.Engine, path string, body interface{}, tenantID string) *httptest.ResponseRecorder {
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewBuffer(b))
	req.Header.Set("Content-Type", "application/json")
	if tenantID != "" {
		req.Header.Set("X-Tenant-Id", tenantID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestCreateInternal_SemTenant_Erro(t *testing.T) {
	r := newInternalRouter(&internalLeadRepo{})
	w := doInternalPost(r, "/internal/leads", map[string]interface{}{
		"name":  "Fulano",
		"phone": "11999990000",
	}, "")
	// Sem tenant → ResolveTenantForInternalRequest falha
	if w.Code == http.StatusCreated {
		t.Fatalf("não deveria criar sem tenant: %s", w.Body.String())
	}
}

func TestCreateInternal_PayloadInvalido_400(t *testing.T) {
	r := newInternalRouter(&internalLeadRepo{})
	// Sem o campo "name" obrigatório
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]interface{}{
		"phone": "11999990000",
	}, "tenant-1")
	if w.Code != http.StatusBadRequest && w.Code != http.StatusUnprocessableEntity {
		t.Fatalf("esperado 4xx (payload inválido), got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateInternal_Sucesso(t *testing.T) {
	repo := &internalLeadRepo{
		createFunc: func(_ context.Context, _ *lead.Lead) error { return nil },
	}
	r := newInternalRouter(repo)
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]interface{}{
		"name":  "Fulano de Tal",
		"phone": "11999990000",
	}, "tenant-1")
	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateInternal_EmailGeradoQuandoAusente(t *testing.T) {
	var leadCriado *lead.Lead
	repo := &internalLeadRepo{
		createFunc: func(_ context.Context, l *lead.Lead) error {
			leadCriado = l
			return nil
		},
	}
	r := newInternalRouter(repo)
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]interface{}{
		"name":  "Sem Email",
		"phone": "11988887777",
	}, "tenant-1")
	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, got %d: %s", w.Code, w.Body.String())
	}
	if leadCriado == nil {
		t.Fatal("lead não foi criado")
	}
	// Email deve ser gerado como placeholder
	if leadCriado.Email == "" {
		t.Fatalf("email deveria ter sido gerado, ficou vazio")
	}
}

func TestCreateInternal_ErroRepo_500(t *testing.T) {
	repo := &internalLeadRepo{
		createFunc: func(_ context.Context, _ *lead.Lead) error {
			return errors.New("disco cheio")
		},
	}
	r := newInternalRouter(repo)
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]interface{}{
		"name":  "Fulano de Souza",
		"phone": "11988887777",
	}, "tenant-1")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateInternal_DuplicadoTelefone_409(t *testing.T) {
	existing := &lead.Lead{
		ID:       "lead-dup",
		TenantID: "tenant-1",
		Name:     "Fulano",
		Phone:    "+5511988887777",
	}
	repo := &internalLeadRepo{
		getByPhoneFunc: func(_ context.Context, tenantID, phone string) (*lead.Lead, error) {
			if tenantID == "tenant-1" && phone == "+5511988887777" {
				return existing, nil
			}
			return nil, nil
		},
	}
	r := newInternalRouter(repo)
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]interface{}{
		"name":  "Fulano Silva",
		"phone": "11 98888-7777",
	}, "tenant-1")
	if w.Code != http.StatusConflict {
		t.Fatalf("esperado 409, got %d: %s", w.Code, w.Body.String())
	}
	if !bytes.Contains(w.Body.Bytes(), []byte("lead-dup")) {
		t.Fatalf("esperado payload do lead existente, got: %s", w.Body.String())
	}
}

// --- UpdateStatusInternal ---

func doInternalPatch(r *gin.Engine, path string, body interface{}, tenantID string) *httptest.ResponseRecorder {
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPatch, path, bytes.NewBuffer(b))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestUpdateStatusInternal_SemTenant_Erro(t *testing.T) {
	r := newInternalRouter(&internalLeadRepo{})
	w := doInternalPatch(r, "/internal/leads/lead-1/status", map[string]interface{}{"status": "CONTACTED"}, "")
	if w.Code == http.StatusOK {
		t.Fatalf("não deveria retornar 200 sem tenant")
	}
}

func TestUpdateStatusInternal_NaoEncontrado_404(t *testing.T) {
	repo := &internalLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, nil
		},
	}
	r := newInternalRouter(repo)
	req := httptest.NewRequest(http.MethodPatch, "/internal/leads/nao-existe/status?tenant_id=tenant-1",
		bytes.NewBufferString(`{"status":"CONTACTED"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d: %s", w.Code, w.Body.String())
	}
}

func TestUpdateStatusInternal_StatusJaAvancado_200SemMudar(t *testing.T) {
	// Lead em status QUALIFIED — CONTACTED não deve regredir
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", Status: "QUALIFIED"}
	repo := &internalLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return l, nil
		},
	}
	r := newInternalRouter(repo)
	req := httptest.NewRequest(http.MethodPatch, "/internal/leads/lead-1/status?tenant_id=tenant-1",
		bytes.NewBufferString(`{"status":"CONTACTED"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200 (sem mudar), got %d: %s", w.Code, w.Body.String())
	}
}

func TestUpdateStatusInternal_Sucesso(t *testing.T) {
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", Status: "NEW"}
	repo := &internalLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return l, nil
		},
		patchFunc: func(_ context.Context, _, _ string, _ *lead.LeadExpectedVersion, _ map[string]interface{}) (*lead.Lead, bool, error) {
			return l, true, nil
		},
	}
	r := newInternalRouter(repo)
	req := httptest.NewRequest(http.MethodPatch, "/internal/leads/lead-1/status?tenant_id=tenant-1",
		bytes.NewBufferString(`{"status":"CONTACTED"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

// --- BrokerHandler.GetByIDInternal ---

func TestBrokerGetByIDInternal_SemTenant_Erro(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID}, nil
		},
	}
	r := gin.New()
	r.GET("/internal/brokers/:id", NewBrokerHandler(repo).GetByIDInternal)

	req := httptest.NewRequest(http.MethodGet, "/internal/brokers/b1", nil)
	// Sem CtxInternalAuthKind configurado → erro
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code == http.StatusOK {
		t.Fatalf("não deveria retornar 200 sem auth interna: %s", w.Body.String())
	}
}

func TestBrokerGetByIDInternal_Sucesso(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*broker.Broker, error) {
			return &broker.Broker{ID: id, TenantID: tenantID, Name: "Interno"}, nil
		},
	}
	r := gin.New()
	r.GET("/internal/brokers/:id", func(c *gin.Context) {
		c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
		c.Set(pkgAuth.CtxInternalAllowedScope, []string{"tenant-1"})
		NewBrokerHandler(repo).GetByIDInternal(c)
	})

	req := httptest.NewRequest(http.MethodGet, "/internal/brokers/b1?tenant_id=tenant-1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestBrokerGetByIDInternal_NaoEncontrado_404(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &fakeBrokerRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*broker.Broker, error) {
			return nil, nil
		},
	}
	r := gin.New()
	r.GET("/internal/brokers/:id", func(c *gin.Context) {
		c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
		c.Set(pkgAuth.CtxInternalAllowedScope, []string{"tenant-1"})
		NewBrokerHandler(repo).GetByIDInternal(c)
	})

	req := httptest.NewRequest(http.MethodGet, "/internal/brokers/x?tenant_id=tenant-1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateInternal_BlocksWhenQuotaOrWhatsAppDenied(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")
	gin.SetMode(gin.TestMode)
	finSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/financial/internal/platform-subscription/access" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"access_control_enabled": true,
					"entitled":               true,
					"status":                 "ACTIVE",
					"features":               []string{"crm"},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"success": true,
			"data": map[string]any{
				"access_control_enabled": true,
				"entitled":               true,
				"allowed":                false,
				"resource":               "leads",
				"used":                   200,
				"limit":                  200,
				"status":                 "ACTIVE",
				"plan_tier":              "starter",
				"reason":                 "limit_reached",
			},
		})
	}))
	defer finSrv.Close()

	svc := service.NewLeadService(&internalLeadRepo{}, nil, nil, nil, nil, nil)
	h := NewLeadInternalHandler(svc, nil).
		WithFinancialClient(&clients.FinancialClient{BaseClient: clients.NewBaseClient(finSrv.URL)})
	r := gin.New()
	r.POST("/internal/leads", func(c *gin.Context) {
		c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
		c.Set(pkgAuth.CtxInternalAllowedScope, []string{"tenant-1"})
		h.CreateInternal(c)
	})

	// 1. WhatsApp on Starter must be denied
	w := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]any{
		"name":   "Cliente WhatsApp",
		"phone":  "11999990000",
		"source": "whatsapp",
	}, "tenant-1")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403 para whatsapp no Starter, veio %d (%s)", w.Code, w.Body.String())
	}

	// 2. Website lead hitting leads quota must be denied
	w2 := doInternalPost(r, "/internal/leads?tenant_id=tenant-1", map[string]any{
		"name":   "Cliente Site",
		"phone":  "11999990000",
		"source": "WEBSITE",
	}, "tenant-1")
	if w2.Code != http.StatusForbidden {
		t.Fatalf("esperado 403 para cota de leads atingida, veio %d (%s)", w2.Code, w2.Body.String())
	}
}
