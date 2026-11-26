package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// ─── Fakes para DelinquencyService ───────────────────────────────────────────

// fakeChargeRepoDelinquency implementa charge.RepositoryInterface com
// métodos suficientes para o DelinquencyService funcionar nos testes.
type fakeChargeRepoDelinquency struct {
	agingReport      []charge.AgingBucket
	delinquencyStats *charge.DelinquencyStats
	overdueCharges   []*charge.Charge
}

func (f *fakeChargeRepoDelinquency) Create(_ context.Context, _ *charge.Charge) error {
	return nil
}
func (f *fakeChargeRepoDelinquency) GetByID(_ context.Context, _, _ string) (*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) GetBySourceEventID(_ context.Context, _, _ string) (*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) Update(_ context.Context, _ *charge.Charge) error {
	return nil
}
func (f *fakeChargeRepoDelinquency) List(_ context.Context, _, _, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoDelinquency) ListByPartyIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoDelinquency) ListByLeadIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoDelinquency) Search(_ context.Context, _ string, _ charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (f *fakeChargeRepoDelinquency) ListOverdue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return f.overdueCharges, nil
}
func (f *fakeChargeRepoDelinquency) BulkUpdateStatus(_ context.Context, _ string, _ []string, _ charge.Status) error {
	return nil
}
func (f *fakeChargeRepoDelinquency) ListByIDs(_ context.Context, _ string, _ []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) ListPendingPastDue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) ListDistinctTenantIDs(_ context.Context) ([]string, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) ListByDealAndCustomer(_ context.Context, _, _, _, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (f *fakeChargeRepoDelinquency) AgingReport(_ context.Context, _ string) ([]charge.AgingBucket, error) {
	return f.agingReport, nil
}
func (f *fakeChargeRepoDelinquency) GetDelinquencyStats(_ context.Context, _ string) (*charge.DelinquencyStats, error) {
	return f.delinquencyStats, nil
}
func (f *fakeChargeRepoDelinquency) GetTenantByChargeID(_ context.Context, _ string) (string, error) {
	return "", nil
}

// fakeCollectionRepoDelinquency implementa collection.RepositoryInterface
// com métodos suficientes para o DelinquencyService funcionar nos testes.
type fakeCollectionRepoDelinquency struct {
	stats *collection.CollectionStats
}

func (f *fakeCollectionRepoDelinquency) Create(_ context.Context, _ *collection.Collection) error {
	return nil
}
func (f *fakeCollectionRepoDelinquency) CreateIdempotent(_ context.Context, _ *collection.Collection) error {
	return nil
}
func (f *fakeCollectionRepoDelinquency) GetByID(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepoDelinquency) Update(_ context.Context, _ *collection.Collection) error {
	return nil
}
func (f *fakeCollectionRepoDelinquency) List(_ context.Context, _, _ string, _, _ int64) ([]*collection.Collection, int64, error) {
	return nil, 0, nil
}
func (f *fakeCollectionRepoDelinquency) AddAction(_ context.Context, _, _ string, _ collection.Action) error {
	return nil
}
func (f *fakeCollectionRepoDelinquency) FindByChargeID(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepoDelinquency) FindByContract(_ context.Context, _, _ string) ([]*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepoDelinquency) FindActiveByDebtor(_ context.Context, _, _ string) (*collection.Collection, error) {
	return nil, nil
}
func (f *fakeCollectionRepoDelinquency) GetStats(_ context.Context, _ string) (*collection.CollectionStats, error) {
	return f.stats, nil
}

// newDelinquencyFullRouter cria um roteador de testes com fakes reais,
// permitindo testar os caminhos felizes do DelinquencyHandler.
func newDelinquencyFullRouter(chargeRepo *fakeChargeRepoDelinquency, collRepo *fakeCollectionRepoDelinquency) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := service.NewDelinquencyService(chargeRepo, collRepo, nil, service.DefaultDelinquencyConfig())
	h := NewDelinquencyHandler(svc)
	r := gin.New()
	r.GET("/delinquency/dashboard", h.GetDashboard)
	r.GET("/delinquency/aging", h.GetAgingReport)
	r.GET("/delinquency/stats", h.GetStats)
	r.POST("/delinquency/process", h.ProcessManual)
	return r
}

// ─── Testes de GetDashboard com tenant ───────────────────────────────────────

func TestDelinquencyGetDashboard_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-delq-1"
	chargeRepo := &fakeChargeRepoDelinquency{
		delinquencyStats: &charge.DelinquencyStats{},
		agingReport:      []charge.AgingBucket{},
	}
	collRepo := &fakeCollectionRepoDelinquency{
		stats: &collection.CollectionStats{},
	}
	r := newDelinquencyFullRouter(chargeRepo, collRepo)

	req := httptest.NewRequest(http.MethodGet, "/delinquency/dashboard", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de GetAgingReport com tenant ─────────────────────────────────────

func TestDelinquencyGetAgingReport_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-delq-2"
	chargeRepo := &fakeChargeRepoDelinquency{
		agingReport: []charge.AgingBucket{
			{Label: "1-30", Count: 2, TotalDebt: 500.0},
		},
	}
	collRepo := &fakeCollectionRepoDelinquency{}
	r := newDelinquencyFullRouter(chargeRepo, collRepo)

	req := httptest.NewRequest(http.MethodGet, "/delinquency/aging", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de GetStats com tenant ───────────────────────────────────────────

func TestDelinquencyGetStats_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-delq-3"
	chargeRepo := &fakeChargeRepoDelinquency{
		delinquencyStats: &charge.DelinquencyStats{
			TotalOverdue: 3,
		},
	}
	collRepo := &fakeCollectionRepoDelinquency{
		stats: &collection.CollectionStats{Active: 1},
	}
	r := newDelinquencyFullRouter(chargeRepo, collRepo)

	req := httptest.NewRequest(http.MethodGet, "/delinquency/stats", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

// ─── Testes de ProcessManual com tenant ──────────────────────────────────────

func TestDelinquencyProcessManual_Sucesso(t *testing.T) {
	// Arrange
	tenantID := "tenant-delq-4"
	chargeRepo := &fakeChargeRepoDelinquency{
		overdueCharges: []*charge.Charge{},
	}
	collRepo := &fakeCollectionRepoDelinquency{}
	r := newDelinquencyFullRouter(chargeRepo, collRepo)

	req := httptest.NewRequest(http.MethodPost, "/delinquency/process", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}
