package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/exports"
)

// fakeExportRepo implementa exports.Repository para testes do ExportHandler.
type fakeExportRepo struct {
	createFunc          func(ctx context.Context, j *exports.Job) error
	getByIDFunc         func(ctx context.Context, tenantID, id string) (*exports.Job, error)
	listByRequesterFunc func(ctx context.Context, tenantID, accountID string, limit, offset int) ([]*exports.Job, error)
}

func (f *fakeExportRepo) Create(ctx context.Context, j *exports.Job) error {
	if f.createFunc != nil {
		return f.createFunc(ctx, j)
	}
	return nil
}
func (f *fakeExportRepo) GetByID(ctx context.Context, tenantID, id string) (*exports.Job, error) {
	if f.getByIDFunc != nil {
		return f.getByIDFunc(ctx, tenantID, id)
	}
	return nil, nil
}
func (f *fakeExportRepo) Update(_ context.Context, _ *exports.Job) error { return nil }
func (f *fakeExportRepo) ListByRequester(ctx context.Context, tenantID, accountID string, limit, offset int) ([]*exports.Job, error) {
	if f.listByRequesterFunc != nil {
		return f.listByRequesterFunc(ctx, tenantID, accountID, limit, offset)
	}
	return []*exports.Job{}, nil
}
func (f *fakeExportRepo) ClaimNextQueued(_ context.Context) (*exports.Job, error) { return nil, nil }

func newExportTestRouter(repo exports.Repository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	svc := exports.NewService(repo)
	h := NewExportHandler(svc)
	r := gin.New()
	r.POST("/leads/export", h.CreateLeadExport)
	r.GET("/exports/:id", h.GetExport)
	r.GET("/exports/mine", h.ListMyExports)
	return r
}

func doExportRequest(r *gin.Engine, method, path string, body interface{}, tenantID, accountID string) *httptest.ResponseRecorder {
	var buf *strings.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		buf = strings.NewReader(string(b))
	} else {
		buf = strings.NewReader("")
	}
	req := httptest.NewRequest(method, path, buf)
	req.Header.Set("Content-Type", "application/json")
	ctx := req.Context()
	if tenantID != "" {
		ctx = pkgcontext.WithTenantID(ctx, tenantID)
	}
	if accountID != "" {
		ctx = pkgcontext.WithAccountID(ctx, accountID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req.WithContext(ctx))
	return w
}

// --- CreateLeadExport ---

func TestCreateLeadExport_SemTenant_403(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "csv"}, "", "acc-1")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestCreateLeadExport_SemAccount_401(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "csv"}, "tenant-1", "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, got %d", w.Code)
	}
}

func TestCreateLeadExport_FormatoInvalido_400(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "xml"}, "tenant-1", "acc-1")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 para formato inválido, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateLeadExport_SemGenerator_400(t *testing.T) {
	// Sem generator registrado para Lead/csv, Submit retorna ErrGeneratorNotFound
	exports.ResetDefault()
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "csv"}, "tenant-1", "acc-1")
	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 (sem generator), got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateLeadExport_ErroRepo_500(t *testing.T) {
	// Registra um generator fake para que IsRegistered retorne true
	exports.Register(exports.EntityType("Lead"), exports.FormatCSV, &fakeExportGenerator{})
	t.Cleanup(exports.ResetDefault)

	repo := &fakeExportRepo{
		createFunc: func(_ context.Context, _ *exports.Job) error {
			return errors.New("disco cheio")
		},
	}
	r := newExportTestRouter(repo)
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "csv"}, "tenant-1", "acc-1")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCreateLeadExport_Sucesso_202(t *testing.T) {
	exports.Register(exports.EntityType("Lead"), exports.FormatCSV, &fakeExportGenerator{})
	t.Cleanup(exports.ResetDefault)

	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodPost, "/leads/export",
		map[string]interface{}{"format": "csv"}, "tenant-1", "acc-1")
	if w.Code != http.StatusAccepted {
		t.Fatalf("esperado 202, got %d: %s", w.Code, w.Body.String())
	}
}

// fakeExportGenerator implementa exports.Generator para testes.
type fakeExportGenerator struct{}

func (g *fakeExportGenerator) Generate(_ context.Context, _ *exports.Job) ([]byte, string, int64, error) {
	return []byte("id,name\n"), "exports/test.csv", 1, nil
}

// --- GetExport ---

func TestGetExport_SemTenant_403(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodGet, "/exports/job-1", nil, "", "acc-1")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestGetExport_NaoEncontrado_404(t *testing.T) {
	repo := &fakeExportRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*exports.Job, error) {
			return nil, nil
		},
	}
	r := newExportTestRouter(repo)
	w := doExportRequest(r, http.MethodGet, "/exports/nao-existe", nil, "tenant-1", "acc-1")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, got %d", w.Code)
	}
}

func TestGetExport_Sucesso_DonoCerto(t *testing.T) {
	job := &exports.Job{
		ID:          "job-1",
		TenantID:    "tenant-1",
		RequestedBy: "acc-1",
		Status:      exports.StatusQueued,
	}
	repo := &fakeExportRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*exports.Job, error) {
			return job, nil
		},
	}
	r := newExportTestRouter(repo)
	w := doExportRequest(r, http.MethodGet, "/exports/job-1", nil, "tenant-1", "acc-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestGetExport_OutroDono_404(t *testing.T) {
	// Um usuário comum não pode ler o export de outro
	job := &exports.Job{
		ID:          "job-1",
		TenantID:    "tenant-1",
		RequestedBy: "acc-dono",
		Status:      exports.StatusQueued,
	}
	repo := &fakeExportRepo{
		getByIDFunc: func(_ context.Context, _, _ string) (*exports.Job, error) {
			return job, nil
		},
	}
	r := newExportTestRouter(repo)
	// acc-atacante ≠ acc-dono, e sem papel de gestão
	w := doExportRequest(r, http.MethodGet, "/exports/job-1", nil, "tenant-1", "acc-atacante")
	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404 (outro dono), got %d: %s", w.Code, w.Body.String())
	}
}

// --- ListMyExports ---

func TestListMyExports_SemTenant_403(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodGet, "/exports/mine", nil, "", "acc-1")
	if w.Code != http.StatusForbidden {
		t.Fatalf("esperado 403, got %d", w.Code)
	}
}

func TestListMyExports_SemAccount_401(t *testing.T) {
	r := newExportTestRouter(&fakeExportRepo{})
	w := doExportRequest(r, http.MethodGet, "/exports/mine", nil, "tenant-1", "")
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, got %d", w.Code)
	}
}

func TestListMyExports_Sucesso(t *testing.T) {
	repo := &fakeExportRepo{
		listByRequesterFunc: func(_ context.Context, _, _ string, _, _ int) ([]*exports.Job, error) {
			return []*exports.Job{{ID: "j1", TenantID: "tenant-1", RequestedBy: "acc-1"}}, nil
		},
	}
	r := newExportTestRouter(repo)
	w := doExportRequest(r, http.MethodGet, "/exports/mine", nil, "tenant-1", "acc-1")
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestListMyExports_Erro500(t *testing.T) {
	repo := &fakeExportRepo{
		listByRequesterFunc: func(_ context.Context, _, _ string, _, _ int) ([]*exports.Job, error) {
			return nil, errors.New("db error")
		},
	}
	r := newExportTestRouter(repo)
	w := doExportRequest(r, http.MethodGet, "/exports/mine", nil, "tenant-1", "acc-1")
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("esperado 500, got %d", w.Code)
	}
}

// --- callerOwnsExport ---

func TestCallerOwnsExport_ProprioDono(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req = req.WithContext(pkgcontext.WithAccountID(req.Context(), "acc-1"))
	c.Request = req

	if !callerOwnsExport(c, "acc-1") {
		t.Fatal("dono deve ter acesso")
	}
}

func TestCallerOwnsExport_OutroDono_SemGestao(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req = req.WithContext(pkgcontext.WithAccountID(req.Context(), "acc-atacante"))
	c.Request = req

	if callerOwnsExport(c, "acc-dono") {
		t.Fatal("outro usuário sem gestão não deve ter acesso")
	}
}

func TestCallerOwnsExport_RequestedByVazio(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/", nil)

	// requestedBy vazio → acesso garantido (job antigo sem dono)
	if !callerOwnsExport(c, "") {
		t.Fatal("requestedBy vazio deve garantir acesso")
	}
}
