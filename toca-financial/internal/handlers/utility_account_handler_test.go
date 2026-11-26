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
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/utility_account"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeUtilityAccountRepo é repositório em memória.
type fakeUtilityAccountRepo struct {
	items map[string]*utility_account.UtilityAccount
}

func newFakeUtilityAccountRepo() *fakeUtilityAccountRepo {
	return &fakeUtilityAccountRepo{items: map[string]*utility_account.UtilityAccount{}}
}

func (r *fakeUtilityAccountRepo) Create(_ context.Context, a *utility_account.UtilityAccount) error {
	r.items[a.ID] = a
	return nil
}

func (r *fakeUtilityAccountRepo) GetByID(_ context.Context, _, id string) (*utility_account.UtilityAccount, error) {
	a, ok := r.items[id]
	if !ok {
		return nil, errors.New("utility account not found")
	}
	return a, nil
}

func (r *fakeUtilityAccountRepo) ListByContract(_ context.Context, tenantID, contractID string) ([]*utility_account.UtilityAccount, error) {
	var out []*utility_account.UtilityAccount
	for _, a := range r.items {
		if a.TenantID == tenantID && a.ContractID == contractID {
			out = append(out, a)
		}
	}
	return out, nil
}

func (r *fakeUtilityAccountRepo) Update(_ context.Context, a *utility_account.UtilityAccount) error {
	r.items[a.ID] = a
	return nil
}

func (r *fakeUtilityAccountRepo) Delete(_ context.Context, _, id string) error {
	delete(r.items, id)
	return nil
}

func newTestUtilityAccountRouter(repo *fakeUtilityAccountRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewUtilityAccountService(repo)
	h := NewUtilityAccountHandler(svc)
	r := gin.New()
	r.POST("/utility-accounts", h.Create)
	r.GET("/utility-accounts", h.List)
	r.GET("/utility-accounts/:id", h.GetByID)
	r.PUT("/utility-accounts/:id", h.Update)
	r.DELETE("/utility-accounts/:id", h.Delete)
	return r
}

func createUABody() string {
	return `{
		"contract_id":"c-1","property_id":"p-1","type":"AGUA",
		"provider":"Sabesp","responsible_party":"TENANT"
	}`
}

// TestUtilityAccountCreate_Sucesso verifica criação de conta utilitária.
func TestUtilityAccountCreate_Sucesso(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/utility-accounts", bytes.NewBufferString(createUABody()))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountCreate_SemTenant retorna 403.
func TestUtilityAccountCreate_SemTenant(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/utility-accounts", bytes.NewBufferString(createUABody()))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountCreate_BodyInvalido retorna 400.
func TestUtilityAccountCreate_BodyInvalido(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/utility-accounts", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountList_SemContractID retorna 400.
func TestUtilityAccountList_SemContractID(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/utility-accounts", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountList_Sucesso retorna 200 com contract_id.
func TestUtilityAccountList_Sucesso(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/utility-accounts?contract_id=c-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountList_SemTenant retorna 403.
func TestUtilityAccountList_SemTenant(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/utility-accounts?contract_id=c-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountGetByID_Sucesso retorna 200.
func TestUtilityAccountGetByID_Sucesso(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	ua := &utility_account.UtilityAccount{ID: "ua-1", TenantID: "tenant-1", ContractID: "c-1"}
	repo.items["ua-1"] = ua

	r := newTestUtilityAccountRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/utility-accounts/ua-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountGetByID_NaoEncontrado retorna 404.
func TestUtilityAccountGetByID_NaoEncontrado(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/utility-accounts/nao-existe", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountGetByID_SemTenant retorna 403.
func TestUtilityAccountGetByID_SemTenant(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/utility-accounts/ua-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountUpdate_Sucesso atualiza um campo.
func TestUtilityAccountUpdate_Sucesso(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	ua := &utility_account.UtilityAccount{
		ID: "ua-2", TenantID: "tenant-1", ContractID: "c-1",
		Type: utility_account.Type("AGUA"), ResponsibleParty: utility_account.ResponsibleParty("TENANT"),
		Provider: "Sabesp",
	}
	repo.items["ua-2"] = ua

	r := newTestUtilityAccountRouter(repo)
	newProv := "Cedae"
	body, _ := json.Marshal(map[string]any{"provider": newProv})
	req := httptest.NewRequest(http.MethodPut, "/utility-accounts/ua-2", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountUpdate_SemTenant retorna 403.
func TestUtilityAccountUpdate_SemTenant(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/utility-accounts/ua-1", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountUpdate_NaoEncontrado retorna 404.
func TestUtilityAccountUpdate_NaoEncontrado(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/utility-accounts/nao-existe", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountDelete_Sucesso remove a conta.
func TestUtilityAccountDelete_Sucesso(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	ua := &utility_account.UtilityAccount{ID: "ua-3", TenantID: "tenant-1", ContractID: "c-1"}
	repo.items["ua-3"] = ua

	r := newTestUtilityAccountRouter(repo)
	req := httptest.NewRequest(http.MethodDelete, "/utility-accounts/ua-3", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestUtilityAccountDelete_SemTenant retorna 403.
func TestUtilityAccountDelete_SemTenant(t *testing.T) {
	repo := newFakeUtilityAccountRepo()
	r := newTestUtilityAccountRouter(repo)

	req := httptest.NewRequest(http.MethodDelete, "/utility-accounts/ua-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}
