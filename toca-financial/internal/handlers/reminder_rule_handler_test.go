package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/reminder_rule"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── Fakes para ReminderRuleService ──────────────────────────────────────────

// fakeReminderRuleRepo implementa reminder_rule.Repository para testes.
type fakeReminderRuleRepo struct {
	rules map[string]*reminder_rule.ReminderRule
}

func newFakeReminderRuleRepo() *fakeReminderRuleRepo {
	return &fakeReminderRuleRepo{rules: make(map[string]*reminder_rule.ReminderRule)}
}

func (f *fakeReminderRuleRepo) Create(_ context.Context, r *reminder_rule.ReminderRule) error {
	f.rules[r.ID] = r
	return nil
}
func (f *fakeReminderRuleRepo) GetByID(_ context.Context, tenantID, id string) (*reminder_rule.ReminderRule, error) {
	if r, ok := f.rules[id]; ok && r.TenantID == tenantID {
		return r, nil
	}
	return nil, nil
}
func (f *fakeReminderRuleRepo) ListByTenant(_ context.Context, tenantID string) ([]*reminder_rule.ReminderRule, error) {
	var out []*reminder_rule.ReminderRule
	for _, r := range f.rules {
		if r.TenantID == tenantID {
			out = append(out, r)
		}
	}
	return out, nil
}
func (f *fakeReminderRuleRepo) ListEnabled(_ context.Context, tenantID string) ([]*reminder_rule.ReminderRule, error) {
	var out []*reminder_rule.ReminderRule
	for _, r := range f.rules {
		if r.TenantID == tenantID && r.Enabled {
			out = append(out, r)
		}
	}
	return out, nil
}
func (f *fakeReminderRuleRepo) Update(_ context.Context, r *reminder_rule.ReminderRule) error {
	f.rules[r.ID] = r
	return nil
}
func (f *fakeReminderRuleRepo) Delete(_ context.Context, tenantID, id string) error {
	if r, ok := f.rules[id]; ok && r.TenantID == tenantID {
		delete(f.rules, id)
	}
	return nil
}
func (f *fakeReminderRuleRepo) ListDistinctTenantIDs(_ context.Context) ([]string, error) {
	seen := map[string]struct{}{}
	var out []string
	for _, r := range f.rules {
		if _, ok := seen[r.TenantID]; !ok {
			seen[r.TenantID] = struct{}{}
			out = append(out, r.TenantID)
		}
	}
	return out, nil
}

// fakeChargeRepoForReminder implementa charge.RepositoryInterface de forma mínima.
type fakeChargeRepoForReminder struct{}

func (f *fakeChargeRepoForReminder) Create(_ context.Context, _ *charge.Charge) error { return nil }
func (f *fakeChargeRepoForReminder) GetByID(_ context.Context, _, _ string) (*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) GetBySourceEventID(_ context.Context, _, _ string) (*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) Update(_ context.Context, _ *charge.Charge) error { return nil }
func (f *fakeChargeRepoForReminder) List(_ context.Context, _, _, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoForReminder) ListByPartyIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoForReminder) ListByLeadIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoForReminder) Search(_ context.Context, _ string, _ charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoForReminder) ListOverdue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) BulkUpdateStatus(_ context.Context, _ string, _ []string, _ charge.Status) error {
	return nil
}
func (f *fakeChargeRepoForReminder) ListByIDs(_ context.Context, _ string, _ []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) ListPendingPastDue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) ListDistinctTenantIDs(_ context.Context) ([]string, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) ListByDealAndCustomer(_ context.Context, _, _, _, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) AgingReport(_ context.Context, _ string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) GetDelinquencyStats(_ context.Context, _ string) (*charge.DelinquencyStats, error) {
	return nil, nil
}
func (f *fakeChargeRepoForReminder) GetTenantByChargeID(_ context.Context, _ string) (string, error) {
	return "", nil
}

// newReminderRuleRouter cria roteador de testes para o ReminderRuleHandler.
func newReminderRuleRouter(repo *fakeReminderRuleRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewReminderRuleService(repo, &fakeChargeRepoForReminder{})
	h := NewReminderRuleHandler(svc)
	r := gin.New()
	r.POST("/reminder-rules", h.Create)
	r.GET("/reminder-rules", h.List)
	r.GET("/reminder-rules/:id", h.GetByID)
	r.PUT("/reminder-rules/:id", h.Update)
	r.DELETE("/reminder-rules/:id", h.Delete)
	r.POST("/reminder-rules/run-now", h.RunNow)
	return r
}

// ─── Testes de Create ─────────────────────────────────────────────────────────

func TestReminderRuleCreate_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	body := map[string]any{
		"name":         "Lembrete 3 dias antes",
		"trigger_type": "BEFORE_DUE",
		"offset_days":  3,
		"channels":     []string{"email"},
		"template":     "Sua cobrança vence em 3 dias",
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/reminder-rules", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestReminderRuleCreate_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-1"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodPost, "/reminder-rules", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — campos obrigatórios faltando → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestReminderRuleCreate_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-2"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	body := map[string]any{
		"name":         "Lembrete 3 dias antes",
		"trigger_type": "BEFORE_DUE",
		"offset_days":  3,
		"channels":     []string{"email"},
		"template":     "Sua cobrança vence em 3 dias",
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/reminder-rules", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusCreated, rec.Code)
}

// ─── Testes de List ───────────────────────────────────────────────────────────

func TestReminderRuleList_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodGet, "/reminder-rules", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestReminderRuleList_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-3"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodGet, "/reminder-rules", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de GetByID ────────────────────────────────────────────────────────

func TestReminderRuleGetByID_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodGet, "/reminder-rules/rule-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestReminderRuleGetByID_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-4"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodGet, "/reminder-rules/rule-nao-existe", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de Update ─────────────────────────────────────────────────────────

func TestReminderRuleUpdate_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodPut, "/reminder-rules/rule-1", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestReminderRuleUpdate_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-5"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodPut, "/reminder-rules/rule-nao-existe", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — regra não encontrada → 404
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

// ─── Testes de Delete ─────────────────────────────────────────────────────────

func TestReminderRuleDelete_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodDelete, "/reminder-rules/rule-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestReminderRuleDelete_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rem-6"
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodDelete, "/reminder-rules/rule-qualquer", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — delete de regra inexistente é no-op → 200
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de RunNow ─────────────────────────────────────────────────────────

func TestReminderRuleRunNow_SemTenant(t *testing.T) {
	// Arrange
	r := newReminderRuleRouter(newFakeReminderRuleRepo())

	req := httptest.NewRequest(http.MethodPost, "/reminder-rules/run-now", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}
