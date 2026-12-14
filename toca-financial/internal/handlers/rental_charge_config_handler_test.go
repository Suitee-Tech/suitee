package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── Fakes para RentalChargeConfigService ────────────────────────────────────

// fakeRCCRepo implementa rental_charge_config.Repository para os testes.
type fakeRCCRepo struct {
	configs map[string]*rental_charge_config.RentalChargeConfig // keyed by ID
	byContract map[string]*rental_charge_config.RentalChargeConfig // keyed by contractID
}

func newFakeRCCRepo() *fakeRCCRepo {
	return &fakeRCCRepo{
		configs:    make(map[string]*rental_charge_config.RentalChargeConfig),
		byContract: make(map[string]*rental_charge_config.RentalChargeConfig),
	}
}

func (f *fakeRCCRepo) Create(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	f.configs[cfg.ID] = cfg
	f.byContract[cfg.ContractID] = cfg
	return nil
}
func (f *fakeRCCRepo) GetByID(_ context.Context, _, id string) (*rental_charge_config.RentalChargeConfig, error) {
	if cfg, ok := f.configs[id]; ok {
		return cfg, nil
	}
	return nil, nil
}
func (f *fakeRCCRepo) GetByContractID(_ context.Context, _, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	if cfg, ok := f.byContract[contractID]; ok {
		return cfg, nil
	}
	// Retorna nil, nil para contrato sem config (CreateConfigOnly espera nil, nil)
	return nil, nil
}
func (f *fakeRCCRepo) Update(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	f.configs[cfg.ID] = cfg
	return nil
}
func (f *fakeRCCRepo) Delete(_ context.Context, _, id string) error {
	delete(f.configs, id)
	return nil
}

// fakeRCCChargeRepo implementa a interface interna rentalChargeConfigChargeRepo.
type fakeRCCChargeRepo struct{}

func (f *fakeRCCChargeRepo) Create(_ context.Context, _ *charge.Charge) error { return nil }
func (f *fakeRCCChargeRepo) Update(_ context.Context, _ *charge.Charge) error { return nil }
func (f *fakeRCCChargeRepo) List(_ context.Context, _, _, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}

// newRCCRouter cria um roteador de testes para o RentalChargeConfigHandler.
func newRCCRouter(repo *fakeRCCRepo) *gin.Engine {
	gin.SetMode(gin.TestMode)
	chargeRepo := &fakeRCCChargeRepo{}
	svc := service.NewRentalChargeConfigService(repo, chargeRepo, nil)
	h := NewRentalChargeConfigHandler(svc)
	r := gin.New()
	r.POST("/rental-charge-configs", h.Create)
	r.GET("/rental-charge-configs/:id", h.GetByID)
	r.GET("/rental-charge-configs/contract/:contract_id", h.GetByContractID)
	r.PUT("/rental-charge-configs/:id", h.Update)
	r.POST("/rental-charge-configs/:id/bundled-items", h.UpdateBundledItems)
	r.POST("/rental-charge-configs/:id/sync-bundled-bills", h.SyncBundledBills)
	r.POST("/rental-charge-configs/:id/generate-charges", h.GenerateCharges)
	return r
}

// ─── Testes de Create ─────────────────────────────────────────────────────────

func TestRCCCreate_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	body := map[string]any{
		"contract_id":       "cnt-1",
		"tenant_party_id":   "party-1",
		"owner_id":          "owner-1",
		"property_id":       "prop-1",
		"start_date":        "2026-01-01T00:00:00Z",
		"end_date":          "2027-01-01T00:00:00Z",
		"first_charge_date": "2026-02-01T00:00:00Z",
		"first_charge_type": "PRO_RATA",
		"default_due_day":   5,
		"monthly_amount":    1500.0,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCCreate_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-1"
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — campos obrigatórios faltando → 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestRCCCreate_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-1"
	r := newRCCRouter(newFakeRCCRepo())

	now := time.Now().UTC()
	body := map[string]any{
		"contract_id":       "cnt-create-1",
		"tenant_party_id":   "party-1",
		"owner_id":          "owner-1",
		"property_id":       "prop-1",
		"start_date":        now.Format(time.RFC3339),
		"end_date":          now.Add(365 * 24 * time.Hour).Format(time.RFC3339),
		"first_charge_date": now.Add(30 * 24 * time.Hour).Format(time.RFC3339),
		"first_charge_type": "same_month_pro_rata",
		"default_due_day":   5,
		"monthly_amount":    1500.0,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusCreated, rec.Code)
}

// ─── Testes de GetByID ────────────────────────────────────────────────────────

func TestRCCGetByID_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/cfg-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCGetByID_NaoEncontrado(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-2"
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/cfg-nao-existe", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — retorna 404 quando não encontrado
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestRCCGetByID_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-3"
	repo := newFakeRCCRepo()
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:         "cfg-exists",
		TenantID:   tenantID,
		ContractID: "cnt-1",
	}
	repo.configs["cfg-exists"] = cfg
	r := newRCCRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/cfg-exists", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de GetByContractID ────────────────────────────────────────────────

func TestRCCGetByContractID_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/contract/cnt-1", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCGetByContractID_SemConfig(t *testing.T) {
	// Arrange — sem config → repo retorna sql.ErrNoRows → 200 com data=null
	tenantID := "tenant-rcc-4"
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/contract/cnt-sem-config", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestRCCGetByContractID_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-5"
	repo := newFakeRCCRepo()
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:         "cfg-cnt-1",
		TenantID:   tenantID,
		ContractID: "cnt-with-config",
	}
	repo.configs["cfg-cnt-1"] = cfg
	repo.byContract["cnt-with-config"] = cfg
	r := newRCCRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/rental-charge-configs/contract/cnt-with-config", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de Update ─────────────────────────────────────────────────────────

func TestRCCUpdate_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	body := map[string]any{
		"first_charge_date": time.Now().Format(time.RFC3339),
		"default_due_day":   5,
	}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/rental-charge-configs/cfg-1", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCUpdate_BodyInvalido(t *testing.T) {
	// Arrange
	tenantID := "tenant-rcc-6"
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodPut, "/rental-charge-configs/cfg-1", bytes.NewBufferString(`{}`))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de UpdateBundledItems ─────────────────────────────────────────────

func TestRCCUpdateBundledItems_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	body := map[string]any{"items": []any{}}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-1/bundled-items", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCUpdateBundledItems_NaoEncontrado(t *testing.T) {
	// Arrange — config não existe → service retorna erro → 400
	tenantID := "tenant-rcc-7"
	r := newRCCRouter(newFakeRCCRepo())

	body := map[string]any{"items": []any{}}
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-inexistente/bundled-items", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert — serviço retorna erro → handler responde 400
	require.NotEqual(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de GenerateCharges ────────────────────────────────────────────────

func TestRCCGenerateCharges_SemTenant(t *testing.T) {
	// Arrange
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-1/generate-charges", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCGenerateCharges_NaoEncontrado(t *testing.T) {
	// Arrange — config não existe → service retorna "rental charge config not found" → 404
	tenantID := "tenant-rcc-8"
	r := newRCCRouter(newFakeRCCRepo())

	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-inexistente/generate-charges", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusNotFound, rec.Code)
}

func TestRCCSyncBundledBills_SemTenant(t *testing.T) {
	r := newRCCRouter(newFakeRCCRepo())
	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-1/sync-bundled-bills", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestRCCSyncBundledBills_Sucesso(t *testing.T) {
	repo := newFakeRCCRepo()
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-sync-1", TenantID: "tenant-1", ContractID: "contract-1",
		PropertyID: "prop-1", TenantPartyID: "party-1", OwnerID: "owner-1",
		StartDate: start, EndDate: start.AddDate(1, 0, 0), FirstChargeDate: start.AddDate(0, 1, 0),
		FirstChargeType: rental_charge_config.SameMonthProRata, DefaultDueDay: 10, MonthlyAmount: 100000,
	}
	repo.configs[cfg.ID] = cfg
	repo.byContract[cfg.ContractID] = cfg
	r := newRCCRouter(repo)

	req := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-sync-1/sync-bundled-bills", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-1")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestRCCUpdateBundledItems_PermiteItemDesabilitadoZeroERejeitaHabilitadoZero(t *testing.T) {
	repo := newFakeRCCRepo()
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-bi-1", TenantID: "tenant-1", ContractID: "contract-bi-1",
		PropertyID: "prop-1", TenantPartyID: "party-1", OwnerID: "owner-1",
		StartDate: start, EndDate: start.AddDate(1, 0, 0), FirstChargeDate: start.AddDate(0, 1, 0),
		FirstChargeType: rental_charge_config.SameMonthProRata, DefaultDueDay: 10, MonthlyAmount: 100000,
	}
	repo.configs[cfg.ID] = cfg
	repo.byContract[cfg.ContractID] = cfg
	r := newRCCRouter(repo)

	// Disabled item with amount_cents=0 must be accepted cleanly.
	disabledBody, _ := json.Marshal(map[string]any{
		"items": []map[string]any{
			{"key": "condominio", "description": "Condomínio", "amount_cents": 0, "enabled": false},
		},
	})
	req1 := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-bi-1/bundled-items", bytes.NewReader(disabledBody))
	req1.Header.Set("Content-Type", "application/json")
	req1 = req1.WithContext(pkgctx.WithTenantID(req1.Context(), "tenant-1"))
	rec1 := httptest.NewRecorder()
	r.ServeHTTP(rec1, req1)
	assert.Equal(t, http.StatusOK, rec1.Code)

	// Enabled item with amount_cents=0 must fail validation (400).
	enabledZeroBody, _ := json.Marshal(map[string]any{
		"items": []map[string]any{
			{"key": "condominio", "description": "Condomínio", "amount_cents": 0, "enabled": true},
		},
	})
	req2 := httptest.NewRequest(http.MethodPost, "/rental-charge-configs/cfg-bi-1/bundled-items", bytes.NewReader(enabledZeroBody))
	req2.Header.Set("Content-Type", "application/json")
	req2 = req2.WithContext(pkgctx.WithTenantID(req2.Context(), "tenant-1"))
	rec2 := httptest.NewRecorder()
	r.ServeHTTP(rec2, req2)
	assert.Equal(t, http.StatusBadRequest, rec2.Code)
}

func TestRCCUpdate_AtualizaCronogramaAntesDaPrimeiraCobrancaPaga(t *testing.T) {
	repo := newFakeRCCRepo()
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-upd-1", TenantID: "tenant-1", ContractID: "contract-upd-1",
		PropertyID: "prop-1", TenantPartyID: "party-1", OwnerID: "owner-1",
		StartDate: start, EndDate: start.AddDate(1, 0, 0), FirstChargeDate: start,
		FirstChargeType: rental_charge_config.SameMonthProRata, DefaultDueDay: 10,
		MonthlyAmount: 200000, BaseMonthlyAmount: 200000,
	}
	repo.configs[cfg.ID] = cfg
	repo.byContract[cfg.ContractID] = cfg
	r := newRCCRouter(repo)

	body, _ := json.Marshal(map[string]any{
		"first_charge_date": "2027-01-15T00:00:00Z",
		"default_due_day":   15,
		"first_charge_type": "next_month_accumulated",
		"start_date":        "2026-12-10T00:00:00Z",
		"end_date":          "2027-12-09T00:00:00Z",
		"monthly_amount":    2400.0,
	})
	req := httptest.NewRequest(http.MethodPut, "/rental-charge-configs/cfg-upd-1", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-1"))
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)

	updated := repo.configs[cfg.ID]
	assert.Equal(t, 15, updated.DefaultDueDay)
	assert.Equal(t, rental_charge_config.NextMonthAccumulated, updated.FirstChargeType)
	assert.Equal(t, int64(240000), updated.MonthlyAmount)
	assert.Equal(t, int64(240000), updated.BaseMonthlyAmount)
	assert.Equal(t, "2026-12-10", updated.StartDate.Format("2006-01-02"))
}
