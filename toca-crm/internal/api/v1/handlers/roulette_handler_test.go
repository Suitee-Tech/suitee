package handlers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// fakeRouletteAuditRepo implementa lead.RouletteAuditRepository.
type fakeRouletteAuditRepo struct {
	listFunc func(ctx context.Context, tenantID string, filter lead.RouletteAuditFilter) ([]*lead.RouletteAuditEntry, int64, error)
}

func (f *fakeRouletteAuditRepo) Create(_ context.Context, _ *lead.RouletteAuditEntry) error {
	return nil
}
func (f *fakeRouletteAuditRepo) List(ctx context.Context, tenantID string, filter lead.RouletteAuditFilter) ([]*lead.RouletteAuditEntry, int64, error) {
	return f.listFunc(ctx, tenantID, filter)
}

// fakeRouletteHistoryRepo implementa lead.RouletteHistoryRepository.
type fakeRouletteHistoryRepo struct {
	listFunc func(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.RouletteHistory, int64, error)
}

func (f *fakeRouletteHistoryRepo) Create(_ context.Context, _ *lead.RouletteHistory) error {
	return nil
}
func (f *fakeRouletteHistoryRepo) List(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.RouletteHistory, int64, error) {
	return f.listFunc(ctx, tenantID, limit, offset)
}

func newRouletteAuditRouter(repo lead.RouletteAuditRepository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewRouletteAuditHandler(repo)
	r.GET("/roulette/audit", h.ListRouletteAudit)
	return r
}

func newRouletteHistoryRouter(repo lead.RouletteHistoryRepository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	h := NewRouletteHistoryHandler(repo)
	r.GET("/roulette/history", h.ListRouletteHistory)
	return r
}

func doSimpleGet(r *gin.Engine, path, tenantID string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req.WithContext(ctx))
	return w
}

// --- RouletteAuditHandler ---

func TestRouletteAudit_Sucesso(t *testing.T) {
	agora := time.Now()
	repo := &fakeRouletteAuditRepo{
		listFunc: func(_ context.Context, tenantID string, _ lead.RouletteAuditFilter) ([]*lead.RouletteAuditEntry, int64, error) {
			return []*lead.RouletteAuditEntry{
				{ID: "a1", TenantID: tenantID, Action: "assign", CreatedAt: agora},
			}, 1, nil
		},
	}
	r := newRouletteAuditRouter(repo)
	w := doSimpleGet(r, "/roulette/audit", "tenant-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestRouletteAudit_SemTenant_403(t *testing.T) {
	r := newRouletteAuditRouter(&fakeRouletteAuditRepo{})
	w := doSimpleGet(r, "/roulette/audit", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestRouletteAudit_Erro500(t *testing.T) {
	repo := &fakeRouletteAuditRepo{
		listFunc: func(_ context.Context, _ string, _ lead.RouletteAuditFilter) ([]*lead.RouletteAuditEntry, int64, error) {
			return nil, 0, errors.New("db timeout")
		},
	}
	r := newRouletteAuditRouter(repo)
	w := doSimpleGet(r, "/roulette/audit", "tenant-1")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

func TestRouletteAudit_ComFiltros(t *testing.T) {
	var capturedFilter lead.RouletteAuditFilter
	repo := &fakeRouletteAuditRepo{
		listFunc: func(_ context.Context, _ string, f lead.RouletteAuditFilter) ([]*lead.RouletteAuditEntry, int64, error) {
			capturedFilter = f
			return []*lead.RouletteAuditEntry{}, 0, nil
		},
	}
	r := newRouletteAuditRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/roulette/audit?action=assign&target_id=lead-x&from=2026-01-01&to=2026-12-31", nil)
	ctx := pkgcontext.WithTenantID(req.Context(), "tenant-1")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req.WithContext(ctx))

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
	if capturedFilter.Action != "assign" {
		t.Fatalf("action não passou ao filtro: %q", capturedFilter.Action)
	}
	if capturedFilter.TargetID != "lead-x" {
		t.Fatalf("target_id não passou ao filtro: %q", capturedFilter.TargetID)
	}
}

// --- parseAuditDate ---

func TestParseAuditDate(t *testing.T) {
	_, err := parseAuditDate("2026-01-15")
	if err != nil {
		t.Fatalf("data YYYY-MM-DD deveria parsear: %v", err)
	}
	_, err = parseAuditDate("2026-01-15T10:00:00Z")
	if err != nil {
		t.Fatalf("RFC3339 deveria parsear: %v", err)
	}
	_, err = parseAuditDate("invalido")
	if err == nil {
		t.Fatal("string inválida deveria retornar erro")
	}
}

// --- RouletteHistoryHandler ---

func TestRouletteHistory_Sucesso(t *testing.T) {
	repo := &fakeRouletteHistoryRepo{
		listFunc: func(_ context.Context, tenantID string, limit, offset int64) ([]*lead.RouletteHistory, int64, error) {
			return []*lead.RouletteHistory{
				{ID: "h1", TenantID: tenantID, LeadID: "lead-1", ToBrokerID: "broker-1"},
			}, 1, nil
		},
	}
	r := newRouletteHistoryRouter(repo)
	w := doSimpleGet(r, "/roulette/history", "tenant-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestRouletteHistory_SemTenant_403(t *testing.T) {
	r := newRouletteHistoryRouter(&fakeRouletteHistoryRepo{})
	w := doSimpleGet(r, "/roulette/history", "")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestRouletteHistory_Erro500(t *testing.T) {
	repo := &fakeRouletteHistoryRepo{
		listFunc: func(_ context.Context, _ string, _, _ int64) ([]*lead.RouletteHistory, int64, error) {
			return nil, 0, errors.New("conexão perdida")
		},
	}
	r := newRouletteHistoryRouter(repo)
	w := doSimpleGet(r, "/roulette/history", "tenant-1")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

func TestRouletteHistory_NotImplemented_RetornaVazio(t *testing.T) {
	repo := &fakeRouletteHistoryRepo{
		listFunc: func(_ context.Context, _ string, _, _ int64) ([]*lead.RouletteHistory, int64, error) {
			// isNotImplemented checks for "not implemented" + "postgres" + "pilot"
			return nil, 0, errors.New("not implemented: postgres pilot")
		},
	}
	r := newRouletteHistoryRouter(repo)
	w := doSimpleGet(r, "/roulette/history", "tenant-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200 (vazio), got %d: %s", w.Code, w.Body.String())
	}
}
