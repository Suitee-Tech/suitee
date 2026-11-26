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
	"github.com/oginoino/toca/toca-financial/internal/domain/withdrawal"
	"github.com/oginoino/toca/toca-financial/internal/services"
)

// fakeWithdrawalRepo é um repositório em memória para testar o WithdrawalHandler.
type fakeWithdrawalRepo struct {
	items map[string]*withdrawal.Withdrawal
}

func newFakeWithdrawalRepo() *fakeWithdrawalRepo {
	return &fakeWithdrawalRepo{items: map[string]*withdrawal.Withdrawal{}}
}

func (r *fakeWithdrawalRepo) Create(_ context.Context, w *withdrawal.Withdrawal) error {
	r.items[w.ID] = w
	return nil
}

func (r *fakeWithdrawalRepo) GetByID(_ context.Context, tenantID, id string) (*withdrawal.Withdrawal, error) {
	w, ok := r.items[id]
	if !ok {
		return nil, errors.New("withdrawal not found")
	}
	if w.TenantID != tenantID {
		return nil, errors.New("withdrawal not found")
	}
	return w, nil
}

func (r *fakeWithdrawalRepo) GetByExternalID(_ context.Context, _, _ string) (*withdrawal.Withdrawal, error) {
	return nil, nil
}

func (r *fakeWithdrawalRepo) Update(_ context.Context, w *withdrawal.Withdrawal) error {
	r.items[w.ID] = w
	return nil
}

func (r *fakeWithdrawalRepo) List(_ context.Context, tenantID, _ string, limit, offset int64) ([]*withdrawal.Withdrawal, int64, error) {
	var out []*withdrawal.Withdrawal
	for _, w := range r.items {
		if w.TenantID == tenantID {
			out = append(out, w)
		}
	}
	return out, int64(len(out)), nil
}

func newTestWithdrawalRouter(repo *fakeWithdrawalRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := services.NewWithdrawalService(repo)
	h := NewWithdrawalHandler(svc)
	r := gin.New()
	r.POST("/withdrawals", h.Request)
	r.GET("/withdrawals", h.List)
	r.GET("/withdrawals/:id", h.GetByID)
	r.POST("/withdrawals/:id/approve", h.Approve)
	r.POST("/withdrawals/:id/submit", h.Submit)
	r.POST("/withdrawals/:id/cancel", h.Cancel)
	return r
}

// TestWithdrawalRequest_Sucesso verifica que o saque é criado com código 201.
func TestWithdrawalRequest_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	body := bytes.NewBufferString(`{"amount_cents":1000,"description":"teste"}`)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals", body)
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "user-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalRequest_SemTenant retorna 403.
func TestWithdrawalRequest_SemTenant(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	body := bytes.NewBufferString(`{"amount_cents":1000}`)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalRequest_BodyInvalido retorna 400 quando o corpo é inválido.
func TestWithdrawalRequest_BodyInvalido(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	// amount_cents ausente — binding falha
	body := bytes.NewBufferString(`{}`)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals", body)
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalList_Sucesso verifica listagem retorna 200.
func TestWithdrawalList_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/withdrawals", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalList_SemTenant retorna 403.
func TestWithdrawalList_SemTenant(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/withdrawals", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalGetByID_Sucesso retorna 200 quando o saque existe.
func TestWithdrawalGetByID_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	w, _ := withdrawal.New("tenant-1", 1000, "desc", "user-1")
	w.ID = "w-1"
	repo.items["w-1"] = w

	r := newTestWithdrawalRouter(repo)
	req := httptest.NewRequest(http.MethodGet, "/withdrawals/w-1", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalGetByID_NaoEncontrado retorna 404.
func TestWithdrawalGetByID_NaoEncontrado(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/withdrawals/nao-existe", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalApprove_Sucesso aprova um saque pendente.
func TestWithdrawalApprove_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	w, _ := withdrawal.New("tenant-1", 1000, "desc", "user-1")
	w.ID = "w-2"
	repo.items["w-2"] = w

	r := newTestWithdrawalRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals/w-2/approve", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "approver-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalApprove_NaoEncontrado retorna 404.
func TestWithdrawalApprove_NaoEncontrado(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/withdrawals/nao-existe/approve", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "approver-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalSubmit_Sucesso liquida um saque aprovado.
func TestWithdrawalSubmit_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	w, _ := withdrawal.New("tenant-1", 1000, "desc", "user-1")
	w.ID = "w-3"
	// Aprova primeiro
	_ = w.Approve("approver-1")
	repo.items["w-3"] = w

	r := newTestWithdrawalRouter(repo)
	body := bytes.NewBufferString(`{"external_ref":"pix-123"}`)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals/w-3/submit", body)
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "operator-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalCancel_Sucesso cancela um saque pendente.
func TestWithdrawalCancel_Sucesso(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	w, _ := withdrawal.New("tenant-1", 1000, "desc", "user-1")
	w.ID = "w-4"
	repo.items["w-4"] = w

	r := newTestWithdrawalRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals/w-4/cancel", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "user-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalCancel_EstadoInvalido retorna 400 quando o saque não pode ser cancelado.
func TestWithdrawalCancel_EstadoInvalido(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	w, _ := withdrawal.New("tenant-1", 1000, "desc", "user-1")
	w.ID = "w-5"
	// Aprova e liquida: não pode mais ser cancelado
	_ = w.Approve("approver-1")
	_ = w.MarkSettledManually("operator-1", "", "")
	repo.items["w-5"] = w

	r := newTestWithdrawalRouter(repo)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals/w-5/cancel", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "user-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}
}

// TestWithdrawalRequest_Idempotencia verifica envio com chave de idempotência.
func TestWithdrawalRequest_Idempotencia(t *testing.T) {
	repo := newFakeWithdrawalRepo()
	r := newTestWithdrawalRouter(repo)

	body := bytes.NewBufferString(`{"amount_cents":500,"description":"idem"}`)
	req := httptest.NewRequest(http.MethodPost, "/withdrawals", body)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "idem-key-1")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	ctx = pkgctx.WithAccountID(ctx, "user-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, corpo = %s", rec.Code, rec.Body.String())
	}

	var payload map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode: %v", err)
	}
}
