package handlers

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/broker_advance"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeBrokerAdvanceRepo implementa broker_advance.Repository em memória.
type fakeBrokerAdvanceRepo struct {
	items    map[string]*broker_advance.Advance
	balances []broker_advance.BrokerBalance
}

func newFakeBrokerAdvanceRepo() *fakeBrokerAdvanceRepo {
	return &fakeBrokerAdvanceRepo{
		items:    map[string]*broker_advance.Advance{},
		balances: []broker_advance.BrokerBalance{},
	}
}

func (r *fakeBrokerAdvanceRepo) GetByID(_ context.Context, _, id string) (*broker_advance.Advance, error) {
	a, ok := r.items[id]
	if !ok {
		return nil, broker_advance.ErrNotFound
	}
	return a, nil
}

func (r *fakeBrokerAdvanceRepo) ListByBroker(_ context.Context, _, _ string, _ broker_advance.ListFilter) ([]*broker_advance.Advance, error) {
	return nil, nil
}

func (r *fakeBrokerAdvanceRepo) List(_ context.Context, _ string, _ broker_advance.ListFilter) ([]*broker_advance.Advance, error) {
	var out []*broker_advance.Advance
	for _, a := range r.items {
		out = append(out, a)
	}
	return out, nil
}

func (r *fakeBrokerAdvanceRepo) Balances(_ context.Context, _ string) ([]broker_advance.BrokerBalance, error) {
	return r.balances, nil
}

func (r *fakeBrokerAdvanceRepo) Create(_ context.Context, a *broker_advance.Advance) error {
	r.items[a.ID] = a
	return nil
}

func (r *fakeBrokerAdvanceRepo) Update(_ context.Context, a *broker_advance.Advance, _ any) error {
	r.items[a.ID] = a
	return nil
}

func newTestBrokerAdvanceRouter(repo *fakeBrokerAdvanceRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewBrokerAdvanceService(repo)
	h := NewBrokerAdvanceHandler(svc)
	r := gin.New()
	r.POST("/broker-advances", h.Create)
	r.GET("/broker-advances", h.List)
	r.POST("/broker-advances/:id/cancel", h.Cancel)
	return r
}

// TestBrokerAdvanceCreate_Sucesso registra um adiantamento.
func TestBrokerAdvanceCreate_Sucesso(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	body := bytes.NewBufferString(`{"broker_id":"broker-1","amount":500,"description":"Adiantamento"}`)
	req := httptest.NewRequest(http.MethodPost, "/broker-advances", body)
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

// TestBrokerAdvanceCreate_SemTenant retorna 403.
func TestBrokerAdvanceCreate_SemTenant(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	body := bytes.NewBufferString(`{"broker_id":"broker-1","amount":500}`)
	req := httptest.NewRequest(http.MethodPost, "/broker-advances", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceCreate_BodyInvalido retorna 400 (ValidationError do ShouldBindJSON).
func TestBrokerAdvanceCreate_BodyInvalido(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	// Sem broker_id e amount=0 → body binding falha
	body := bytes.NewBufferString(`{}`)
	req := httptest.NewRequest(http.MethodPost, "/broker-advances", body)
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// O handler chama ValidationError (400) quando broker_id/amount ausentes
	if rec.Code != http.StatusBadRequest && rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceCreate_ComGrantedAt verifica parsing de data.
func TestBrokerAdvanceCreate_ComGrantedAt(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	body := bytes.NewBufferString(`{"broker_id":"broker-2","amount":300,"granted_at":"2026-01-15"}`)
	req := httptest.NewRequest(http.MethodPost, "/broker-advances", body)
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

// TestBrokerAdvanceList_Sucesso retorna 200.
func TestBrokerAdvanceList_Sucesso(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/broker-advances", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceList_ComFiltros retorna 200 com filtros de query.
func TestBrokerAdvanceList_ComFiltros(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/broker-advances?broker_id=b-1&open=true&status=OPEN,CANCELLED&limit=10", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceList_SemTenant retorna 403.
func TestBrokerAdvanceList_SemTenant(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/broker-advances", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceCancel_Sucesso cancela adiantamento sem abatimentos.
func TestBrokerAdvanceCancel_Sucesso(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	// Cria manualmente um adiantamento sem abatimentos
	a := &broker_advance.Advance{
		ID:          "adv-1",
		TenantID:    "tenant-1",
		BrokerID:    "broker-1",
		AmountCents: 50000,
		Status:      broker_advance.StatusOpen,
		GrantedAt:   time.Now(),
	}
	repo.items["adv-1"] = a

	r := newTestBrokerAdvanceRouter(repo)
	body := bytes.NewBufferString(`{"reason":"Erro de lançamento"}`)
	req := httptest.NewRequest(http.MethodPost, "/broker-advances/adv-1/cancel", body)
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceCancel_NaoEncontrado retorna 404.
func TestBrokerAdvanceCancel_NaoEncontrado(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/broker-advances/nao-existe/cancel", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "admin-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestBrokerAdvanceCancel_SemTenant retorna 403.
func TestBrokerAdvanceCancel_SemTenant(t *testing.T) {
	repo := newFakeBrokerAdvanceRepo()
	r := newTestBrokerAdvanceRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/broker-advances/adv-1/cancel", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}
