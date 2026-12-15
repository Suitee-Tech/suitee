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
	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
)

// fakeFiscalRepo implementa service.FiscalRepository para testes.
type fakeFiscalRepo struct {
	createDimobFunc    func(ctx context.Context, d *fiscal.DimobReport) error
	getDimobByIDFunc   func(ctx context.Context, tenantID, id string) (*fiscal.DimobReport, error)
	listDimobFunc      func(ctx context.Context, tenantID string) ([]*fiscal.DimobReport, error)
	getDimobByYearFunc func(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error)
	updateDimobFunc    func(ctx context.Context, d *fiscal.DimobReport) error
	saveDimobFunc      func(ctx context.Context, d *fiscal.DimobReport) error

	createNfseFunc func(ctx context.Context, n *fiscal.Nfse) error
	saveNfseFunc   func(ctx context.Context, n *fiscal.Nfse) error
	listNfseFunc   func(ctx context.Context, tenantID, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error)

	createInformeFunc func(ctx context.Context, i *fiscal.Informe) error
	updateInformeFunc func(ctx context.Context, i *fiscal.Informe) error
	saveInformeFunc   func(ctx context.Context, i *fiscal.Informe) error
	listInformesFunc  func(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error)
	getInformeByID    func(ctx context.Context, tenantID, id string) (*fiscal.Informe, error)

	listDeadlinesFunc   func(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error)
	getCalendarFunc     func(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error)
	addReportFunc       func(ctx context.Context, h *fiscal.ReportHistory) error
	saveReportFunc      func(ctx context.Context, h *fiscal.ReportHistory) error
	listReportHistFunc  func(ctx context.Context, tenantID string, filter fiscal.ReportHistoryFilter) ([]*fiscal.ReportHistory, int64, error)
	archiveReportFunc   func(ctx context.Context, tenantID, id string) error
	getReportByIDFunc   func(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error)
	countChargesFunc    func(ctx context.Context, tenantID string, year int, t string) (int, float64, error)
}

var _ service.FiscalRepository = (*fakeFiscalRepo)(nil)

func (f *fakeFiscalRepo) CreateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	if f.createDimobFunc != nil {
		return f.createDimobFunc(ctx, d)
	}
	return nil
}
func (f *fakeFiscalRepo) GetDimobByID(ctx context.Context, tenantID, id string) (*fiscal.DimobReport, error) {
	if f.getDimobByIDFunc != nil {
		return f.getDimobByIDFunc(ctx, tenantID, id)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) ListDimob(ctx context.Context, tenantID string) ([]*fiscal.DimobReport, error) {
	if f.listDimobFunc != nil {
		return f.listDimobFunc(ctx, tenantID)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) GetDimobByYear(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	if f.getDimobByYearFunc != nil {
		return f.getDimobByYearFunc(ctx, tenantID, year)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) UpdateDimob(ctx context.Context, d *fiscal.DimobReport) error {
	if f.updateDimobFunc != nil {
		return f.updateDimobFunc(ctx, d)
	}
	return nil
}
func (f *fakeFiscalRepo) SaveDimob(ctx context.Context, d *fiscal.DimobReport) error {
	if f.saveDimobFunc != nil {
		return f.saveDimobFunc(ctx, d)
	}
	return nil
}
func (f *fakeFiscalRepo) CreateNfse(ctx context.Context, n *fiscal.Nfse) error {
	if f.createNfseFunc != nil {
		return f.createNfseFunc(ctx, n)
	}
	return nil
}
func (f *fakeFiscalRepo) SaveNfse(ctx context.Context, n *fiscal.Nfse) error {
	if f.saveNfseFunc != nil {
		return f.saveNfseFunc(ctx, n)
	}
	return nil
}
func (f *fakeFiscalRepo) ListNfse(ctx context.Context, tenantID, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	if f.listNfseFunc != nil {
		return f.listNfseFunc(ctx, tenantID, status, referenceMonth, limit, offset)
	}
	return nil, 0, nil
}
func (f *fakeFiscalRepo) CreateInforme(ctx context.Context, i *fiscal.Informe) error {
	if f.createInformeFunc != nil {
		return f.createInformeFunc(ctx, i)
	}
	return nil
}
func (f *fakeFiscalRepo) UpdateInforme(ctx context.Context, i *fiscal.Informe) error {
	if f.updateInformeFunc != nil {
		return f.updateInformeFunc(ctx, i)
	}
	return nil
}
func (f *fakeFiscalRepo) SaveInforme(ctx context.Context, i *fiscal.Informe) error {
	if f.saveInformeFunc != nil {
		return f.saveInformeFunc(ctx, i)
	}
	return nil
}
func (f *fakeFiscalRepo) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	if f.listInformesFunc != nil {
		return f.listInformesFunc(ctx, tenantID, year)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) GetInformeByID(ctx context.Context, tenantID, id string) (*fiscal.Informe, error) {
	if f.getInformeByID != nil {
		return f.getInformeByID(ctx, tenantID, id)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) ListDeadlines(ctx context.Context, tenantID string) ([]*fiscal.FiscalDeadline, error) {
	if f.listDeadlinesFunc != nil {
		return f.listDeadlinesFunc(ctx, tenantID)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	if f.getCalendarFunc != nil {
		return f.getCalendarFunc(ctx, tenantID, year)
	}
	return []*fiscal.FiscalDeadline{}, nil
}
func (f *fakeFiscalRepo) AddReportHistory(ctx context.Context, h *fiscal.ReportHistory) error {
	if f.addReportFunc != nil {
		return f.addReportFunc(ctx, h)
	}
	return nil
}
func (f *fakeFiscalRepo) SaveReport(ctx context.Context, h *fiscal.ReportHistory) error {
	if f.saveReportFunc != nil {
		return f.saveReportFunc(ctx, h)
	}
	return nil
}
func (f *fakeFiscalRepo) ListReportHistory(ctx context.Context, tenantID string, filter fiscal.ReportHistoryFilter) ([]*fiscal.ReportHistory, int64, error) {
	if f.listReportHistFunc != nil {
		return f.listReportHistFunc(ctx, tenantID, filter)
	}
	return nil, 0, nil
}
func (f *fakeFiscalRepo) ArchiveReport(ctx context.Context, tenantID, id string) error {
	if f.archiveReportFunc != nil {
		return f.archiveReportFunc(ctx, tenantID, id)
	}
	return nil
}
func (f *fakeFiscalRepo) GetReportByID(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error) {
	if f.getReportByIDFunc != nil {
		return f.getReportByIDFunc(ctx, tenantID, id)
	}
	return nil, nil
}
func (f *fakeFiscalRepo) CountChargesByYear(ctx context.Context, tenantID string, year int, t string) (int, float64, error) {
	if f.countChargesFunc != nil {
		return f.countChargesFunc(ctx, tenantID, year, t)
	}
	return 0, 0, nil
}

// newFiscalHandlerRouter cria um roteador gin de testes com as rotas de fiscal.
func newFiscalHandlerRouter(repo service.FiscalRepository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	svc := service.NewFiscalService(repo)
	h := NewFiscalHandler(svc)
	r.GET("/fiscal/calendar", h.GetCalendar)
	r.GET("/fiscal/dimob/:year", h.GetDimobStatus)
	r.POST("/fiscal/dimob/generate", h.GenerateDimob)
	r.GET("/fiscal/nfse", h.ListNfse)
	r.GET("/fiscal/informes", h.ListInformes)
	r.GET("/fiscal/reports", h.ListReports)
	return r
}

// ─── Testes de GetCalendar ────────────────────────────────────────────────────

func TestFiscalGetCalendar_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-fisc-1"
	repo := &fakeFiscalRepo{
		getCalendarFunc: func(ctx context.Context, tid string, year int) ([]*fiscal.FiscalDeadline, error) {
			assert.Equal(t, tenantID, tid)
			return []*fiscal.FiscalDeadline{}, nil
		},
	}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/calendar?year=2024", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestFiscalGetCalendar_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/calendar", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de GetDimobStatus ─────────────────────────────────────────────────

func TestFiscalGetDimobStatus_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-dimob-1"
	repo := &fakeFiscalRepo{
		getDimobByYearFunc: func(ctx context.Context, tid string, year int) (*fiscal.DimobReport, error) {
			return &fiscal.DimobReport{TenantID: tid, Year: year}, nil
		},
		countChargesFunc: func(ctx context.Context, tenantID string, year int, t string) (int, float64, error) {
			return 0, 0, nil
		},
	}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/dimob/2024", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestFiscalGetDimobStatus_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/dimob/2024", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalGetDimobStatus_AnoInvalido(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/dimob/naoumano", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de GenerateDimob ──────────────────────────────────────────────────

func TestFiscalGenerateDimob_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	body := map[string]interface{}{"year": 2024}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/fiscal/dimob/generate", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalGenerateDimob_BodyInvalido(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	// Body sem campo "year" obrigatório
	body := map[string]interface{}{}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/fiscal/dimob/generate", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

// ─── Testes de ListNfse ───────────────────────────────────────────────────────

func TestFiscalListNfse_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-nfse-1"
	repo := &fakeFiscalRepo{
		listNfseFunc: func(ctx context.Context, tid, status, referenceMonth string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
			assert.Equal(t, tenantID, tid)
			return []*fiscal.Nfse{}, 0, nil
		},
	}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/nfse", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestFiscalListNfse_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/nfse", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de ListInformes ───────────────────────────────────────────────────

func TestFiscalListInformes_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-inform-1"
	repo := &fakeFiscalRepo{
		listInformesFunc: func(ctx context.Context, tid string, year int) ([]*fiscal.Informe, error) {
			assert.Equal(t, tenantID, tid)
			return []*fiscal.Informe{}, nil
		},
	}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/informes?year=2024", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestFiscalListInformes_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/informes", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

// ─── Testes de ListReports ────────────────────────────────────────────────────

func TestFiscalListReports_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-rep-1"
	repo := &fakeFiscalRepo{
		listReportHistFunc: func(ctx context.Context, tid string, filter fiscal.ReportHistoryFilter) ([]*fiscal.ReportHistory, int64, error) {
			assert.Equal(t, tenantID, tid)
			return []*fiscal.ReportHistory{}, 0, nil
		},
	}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/reports", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestFiscalListReports_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeFiscalRepo{}
	r := newFiscalHandlerRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/reports", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestFiscalSubmitDimob_SuccessAndValidation(t *testing.T) {
	repo := &fakeFiscalRepo{
		getDimobByYearFunc: func(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
			d := fiscal.NewDimobReport(tenantID, year)
			d.Status = fiscal.DimobStatusReady
			d.DeclaranteCNPJ = "11.222.333/0001-81"
			return d, nil
		},
	}
	r := newFiscalHandlerRouter(repo)
	r.POST("/fiscal/dimob/:year/submit", NewFiscalHandler(service.NewFiscalService(repo)).SubmitDimob)

	body, _ := json.Marshal(map[string]string{"receipt_number": "9876543210"})
	req := httptest.NewRequest(http.MethodPost, "/fiscal/dimob/2025/submit", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-dimob-1"))
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Body.String(), `"status":"SUBMITTED"`)
	assert.Contains(t, rec.Body.String(), `"receipt_number":"9876543210"`)
}

func TestFiscalDownloadReport_StreamsImmutableSnapshot(t *testing.T) {
	repo := &fakeFiscalRepo{
		getReportByIDFunc: func(ctx context.Context, tenantID, id string) (*fiscal.ReportHistory, error) {
			h := fiscal.NewReportHistory(tenantID, "DIMOB", "DIMOB 2025", "/api/v1/fiscal/dimob/2025/file")
			h.Filename = "dimob-2025.txt"
			h.ContentType = "text/plain; charset=utf-8"
			h.FileContent = "DIMOB-SNAPSHOT-CONTENT"
			return h, nil
		},
	}
	r := newFiscalHandlerRouter(repo)
	r.GET("/fiscal/reports/:id/download", NewFiscalHandler(service.NewFiscalService(repo)).DownloadReport)

	req := httptest.NewRequest(http.MethodGet, "/fiscal/reports/rep-1/download", nil)
	req = req.WithContext(pkgctx.WithTenantID(req.Context(), "tenant-rep-1"))
	rec := httptest.NewRecorder()

	r.ServeHTTP(rec, req)
	assert.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "DIMOB-SNAPSHOT-CONTENT", rec.Body.String())
	assert.Contains(t, rec.Header().Get("Content-Disposition"), "dimob-2025.txt")
}
