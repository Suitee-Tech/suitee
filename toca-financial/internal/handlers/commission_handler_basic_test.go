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
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeCommissionRepo implementa services.CommissionRepository em memória.
type fakeCommissionRepo struct {
	items map[string]*commission.Commission
}

func newFakeCommissionRepo() *fakeCommissionRepo {
	return &fakeCommissionRepo{items: map[string]*commission.Commission{}}
}

func (r *fakeCommissionRepo) Create(_ context.Context, c *commission.Commission) error {
	r.items[c.ID] = c
	return nil
}
func (r *fakeCommissionRepo) GetByID(_ context.Context, _, id string) (*commission.Commission, error) {
	c, ok := r.items[id]
	if !ok {
		return nil, errors.New("commission not found")
	}
	return c, nil
}
func (r *fakeCommissionRepo) GetBySourceEventID(_ context.Context, _, sourceEventID string) (*commission.Commission, error) {
	for _, c := range r.items {
		if c.SourceEventID == sourceEventID {
			return c, nil
		}
	}
	return nil, nil
}
func (r *fakeCommissionRepo) List(_ context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	var out []*commission.Commission
	for _, c := range r.items {
		if c.TenantID == tenantID {
			out = append(out, c)
		}
	}
	return out, int64(len(out)), nil
}
func (r *fakeCommissionRepo) UpdateStatus(_ context.Context, tenantID, id string, status commission.Status) error {
	c, ok := r.items[id]
	if !ok {
		return errors.New("commission not found")
	}
	c.Status = status
	return nil
}
func (r *fakeCommissionRepo) UpdateStatusByDealID(_ context.Context, _, _ string, _ commission.Status) error {
	return nil
}
func (r *fakeCommissionRepo) Update(_ context.Context, c *commission.Commission) error {
	r.items[c.ID] = c
	return nil
}
func (r *fakeCommissionRepo) ListByDealID(_ context.Context, _, _ string) ([]*commission.Commission, error) {
	return nil, nil
}
func (r *fakeCommissionRepo) ListByBrokerID(_ context.Context, _, _ string, _, _ int64) ([]*commission.Commission, int64, error) {
	return nil, 0, nil
}
func (r *fakeCommissionRepo) ListByPropertyID(_ context.Context, tenantID, propertyID string, _, _ int64) ([]*commission.Commission, int64, error) {
	var out []*commission.Commission
	for _, c := range r.items {
		if c.TenantID == tenantID && c.PropertyID == propertyID {
			out = append(out, c)
		}
	}
	return out, int64(len(out)), nil
}
func (r *fakeCommissionRepo) Delete(_ context.Context, id, _ string) error {
	delete(r.items, id)
	return nil
}

func newTestCommissionRouter(repo *fakeCommissionRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewCommissionService(repo)
	h := NewCommissionHandler(svc)
	r := gin.New()
	r.POST("/commissions", h.Create)
	r.POST("/commissions/batch", h.CreateBatch)
	r.GET("/commissions", h.List)
	r.GET("/commissions/:id", h.GetByID)
	r.GET("/commissions/deal/:dealId", h.ListByDeal)
	r.GET("/commissions/broker/:brokerId", h.ListByBroker)
	return r
}

// TestCommissionCreate_Sucesso cria uma comissão simples.
func TestCommissionCreate_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id":   "deal-1",
		"broker_id": "broker-1",
		"amount":    5000.0,
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreate_SemTenant retorna 403.
func TestCommissionCreate_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{"deal_id": "d-1", "broker_id": "b-1", "amount": 100.0})
	req := httptest.NewRequest(http.MethodPost, "/commissions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreate_BodyInvalido retorna 400.
func TestCommissionCreate_BodyInvalido(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/commissions", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreate_ComRole cria com Role e Percentage.
func TestCommissionCreate_ComRole(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id":     "deal-2",
		"broker_id":   "broker-2",
		"contract_id": "c-2",
		"role":        "captacao",
		"percentage":  50.0,
		"amount":      2500.0,
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreate_ComIdempotencia usa source_event_id.
func TestCommissionCreate_ComIdempotencia(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id":        "deal-3",
		"broker_id":      "broker-3",
		"amount":         1000.0,
		"source_event_id": "evt-commission-1",
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreateBatch_Sucesso cria lote de comissões.
func TestCommissionCreateBatch_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id": "deal-b1",
		"splits": []map[string]any{
			{"broker_id": "b-1", "role": "captacao", "percentage": 60.0, "amount": 3000.0},
			{"broker_id": "b-2", "role": "angariador", "percentage": 40.0, "amount": 2000.0},
		},
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions/batch", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreateBatch_PercentagemExcede retorna 400.
func TestCommissionCreateBatch_PercentagemExcede(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id": "deal-b2",
		"splits": []map[string]any{
			{"broker_id": "b-1", "percentage": 70.0, "amount": 3500.0},
			{"broker_id": "b-2", "percentage": 50.0, "amount": 2500.0},
		},
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions/batch", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionCreateBatch_SemTenant retorna 403.
func TestCommissionCreateBatch_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"deal_id": "deal-b3",
		"splits":  []map[string]any{{"broker_id": "b-1", "amount": 1000.0}},
	})
	req := httptest.NewRequest(http.MethodPost, "/commissions/batch", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionList_Sucesso lista comissões.
func TestCommissionList_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions?limit=10&offset=0", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionList_SemTenant retorna 403.
func TestCommissionList_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionGetByID_Sucesso retorna 200.
func TestCommissionGetByID_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	c := &commission.Commission{ID: "comm-1", TenantID: "tenant-1", DealID: "deal-1", BrokerID: "broker-1"}
	repo.items["comm-1"] = c

	r := newTestCommissionRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/commissions/comm-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionGetByID_NaoEncontrado retorna 404.
func TestCommissionGetByID_NaoEncontrado(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/nao-existe", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionGetByID_SemTenant retorna 403.
func TestCommissionGetByID_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/comm-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionListByDeal_Sucesso retorna 200.
func TestCommissionListByDeal_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/deal/deal-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionListByDeal_SemTenant retorna 403.
func TestCommissionListByDeal_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/deal/deal-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionListByBroker_Sucesso retorna 200.
func TestCommissionListByBroker_Sucesso(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/broker/broker-1?limit=10&offset=0", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionListByBroker_SemTenant retorna 403.
func TestCommissionListByBroker_SemTenant(t *testing.T) {
	repo := newFakeCommissionRepo()
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions/broker/broker-1", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestCommissionList_ByPropertyID filtra apenas comissões do imóvel e tenant solicitados.
func TestCommissionList_ByPropertyID(t *testing.T) {
	repo := newFakeCommissionRepo()
	repo.items["comm-p1"] = &commission.Commission{ID: "comm-p1", TenantID: "tenant-1", PropertyID: "prop-1", BrokerID: "broker-1", DealID: "deal-1", Amount: 5000}
	repo.items["comm-p2"] = &commission.Commission{ID: "comm-p2", TenantID: "tenant-1", PropertyID: "prop-2", BrokerID: "broker-2", DealID: "deal-2", Amount: 8000}
	r := newTestCommissionRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commissions?property_id=prop-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.Bytes()
	if !bytes.Contains(body, []byte("comm-p1")) || bytes.Contains(body, []byte("comm-p2")) {
		t.Fatalf("esperado apenas comm-p1 para prop-1, obtido: %s", body)
	}
}
