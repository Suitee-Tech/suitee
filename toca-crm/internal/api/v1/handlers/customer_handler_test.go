package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// fakeLeadRepo implementa lead.Repository (apenas os métodos usados pelo CustomerHandler).
type fakeLeadRepo struct {
	lead.Repository
	getByIDFunc        func(ctx context.Context, tenantID, id string) (*lead.Lead, error)
	listByAccountIDFunc func(ctx context.Context, tenantID, accountID string, limit int64) ([]*lead.Lead, error)
}

func (f *fakeLeadRepo) GetByID(ctx context.Context, tenantID, id string) (*lead.Lead, error) {
	if f.getByIDFunc != nil {
		return f.getByIDFunc(ctx, tenantID, id)
	}
	return nil, errors.New("not found")
}

func (f *fakeLeadRepo) ListByAccountID(ctx context.Context, tenantID, accountID string, limit int64) ([]*lead.Lead, error) {
	if f.listByAccountIDFunc != nil {
		return f.listByAccountIDFunc(ctx, tenantID, accountID, limit)
	}
	return nil, nil
}

func newCustomerTestRouter(repo lead.Repository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewCustomerHandler(repo)
	r.GET("/customers/:id", h.GetProfile)
	r.GET("/customers/:id/leads", h.ListLeads)
	r.GET("/customers/:id/summary", h.GetSummary)
	return r
}

func doCustomerGet(r *gin.Engine, path, tenantID, authToken string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	if authToken != "" {
		ctx = pkgcontext.WithAuthToken(ctx, authToken)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req.WithContext(ctx))
	return w
}

// --- GetProfile ---

func TestCustomerGetProfile_SemTenant_403(t *testing.T) {
	r := newCustomerTestRouter(&fakeLeadRepo{})
	w := doCustomerGet(r, "/customers/lead-1", "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestCustomerGetProfile_NaoEncontrado_404(t *testing.T) {
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, nil
		},
		listByAccountIDFunc: func(_ context.Context, _, _ string, _ int64) ([]*lead.Lead, error) {
			return nil, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/nao-existe", "tenant-1", "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCustomerGetProfile_Sucesso_SemAccountID(t *testing.T) {
	// Lead sem AccountID → retorna só o lead como primary
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", AccountID: ""}
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*lead.Lead, error) {
			return l, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/lead-1", "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCustomerGetProfile_Sucesso_ComAccountID(t *testing.T) {
	primary := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", AccountID: "conta-1"}
	secundario := &lead.Lead{ID: "lead-2", TenantID: "tenant-1", AccountID: "conta-1"}
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*lead.Lead, error) {
			return primary, nil
		},
		listByAccountIDFunc: func(_ context.Context, tenantID, accountID string, limit int64) ([]*lead.Lead, error) {
			return []*lead.Lead{primary, secundario}, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/lead-1", "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCustomerGetProfile_ErroRepo_404(t *testing.T) {
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, errors.New("db error")
		},
		listByAccountIDFunc: func(_ context.Context, _, _ string, _ int64) ([]*lead.Lead, error) {
			return nil, errors.New("db error")
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/x", "tenant-1", "")
	// resolveCustomer retorna erro → 404
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

// --- ListLeads ---

func TestCustomerListLeads_SemTenant_403(t *testing.T) {
	r := newCustomerTestRouter(&fakeLeadRepo{})
	w := doCustomerGet(r, "/customers/lead-1/leads", "", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestCustomerListLeads_Sucesso(t *testing.T) {
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", AccountID: ""}
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*lead.Lead, error) {
			return l, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/lead-1/leads", "tenant-1", "")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCustomerListLeads_NaoEncontrado_404(t *testing.T) {
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, nil
		},
		listByAccountIDFunc: func(_ context.Context, _, _ string, _ int64) ([]*lead.Lead, error) {
			return nil, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/x/leads", "tenant-1", "")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

// --- GetSummary ---

func TestCustomerGetSummary_SemTenant_403(t *testing.T) {
	r := newCustomerTestRouter(&fakeLeadRepo{})
	w := doCustomerGet(r, "/customers/lead-1/summary", "", "token-abc")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestCustomerGetSummary_SemToken_401(t *testing.T) {
	r := newCustomerTestRouter(&fakeLeadRepo{})
	w := doCustomerGet(r, "/customers/lead-1/summary", "tenant-1", "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, got %d", w.Code)
	}
}

func TestCustomerGetSummary_NaoEncontrado_404(t *testing.T) {
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) {
			return nil, nil
		},
		listByAccountIDFunc: func(_ context.Context, _, _ string, _ int64) ([]*lead.Lead, error) {
			return nil, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/x/summary", "tenant-1", "tok")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

func TestCustomerGetSummary_Sucesso_SemServicosExternos(t *testing.T) {
	// Com URLs de serviços externos em branco, GetSummary deve retornar 200
	// com dealsCount=0, ticketsCount=0, openCharges=0.
	l := &lead.Lead{ID: "lead-1", TenantID: "tenant-1", AccountID: "", Name: "Cliente X"}
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, tenantID, id string) (*lead.Lead, error) {
			return l, nil
		},
	}
	r := newCustomerTestRouter(repo)
	w := doCustomerGet(r, "/customers/lead-1/summary", "tenant-1", "tok")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCustomerGetSummary_BatchesCalendarAppointmentsInsteadOfNPlusOne(t *testing.T) {
	var calendarCalls atomic.Int32
	var gotQuery string
	calSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calendarCalls.Add(1)
		gotQuery = r.URL.RawQuery
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"id":"a1","date":"2099-12-20","time":"15:00","status":"Confirmado"},{"id":"a2","date":"2099-12-10","time":"09:30","status":"Confirmado"}]}`))
	}))
	defer calSrv.Close()

	leads := []*lead.Lead{
		{ID: "lead-1", TenantID: "tenant-1", AccountID: "conta-1", Name: "Cliente"},
		{ID: "lead-2", TenantID: "tenant-1", AccountID: "conta-1", Name: "Cliente"},
		{ID: "lead-3", TenantID: "tenant-1", AccountID: "conta-1", Name: "Cliente"},
	}
	repo := &fakeLeadRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*lead.Lead, error) { return leads[0], nil },
		listByAccountIDFunc: func(_ context.Context, _, _ string, _ int64) ([]*lead.Lead, error) {
			return leads, nil
		},
	}

	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewCustomerHandler(repo)
	h.calendarURL = calSrv.URL
	r.GET("/customers/:id/summary", h.GetSummary)

	w := doCustomerGet(r, "/customers/lead-1/summary", "tenant-1", "tok")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	if calls := calendarCalls.Load(); calls != 1 {
		t.Fatalf("esperava 1 requisição em lote ao calendar para 3 leads, ocorreram %d", calls)
	}
	for _, sub := range []string{"lead_ids=", "lead-1", "lead-2", "lead-3", "sort=asc"} {
		if !strings.Contains(gotQuery, sub) {
			t.Fatalf("query faltando %q: %s", sub, gotQuery)
		}
	}
	if body := w.Body.String(); !strings.Contains(body, "2099-12-10T09:30:00Z") {
		t.Fatalf("next_visit não escolheu a visita mais próxima: %s", body)
	}
}
