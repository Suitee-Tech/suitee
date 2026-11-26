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
	repositories "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// fakeTenantCommissionRulesRepo é um fake do TenantCommissionRulesRepository
// para uso nos testes de CommissionRulesHandler.
type fakeTenantCommissionRulesRepo struct {
	listFunc   func(ctx context.Context, tenantID string) ([]commission.Rule, error)
	upsertFunc func(ctx context.Context, tenantID string, rules []commission.Rule) error
}

var _ repositories.TenantCommissionRulesRepository = (*fakeTenantCommissionRulesRepo)(nil)

func (f *fakeTenantCommissionRulesRepo) List(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	if f.listFunc != nil {
		return f.listFunc(ctx, tenantID)
	}
	return nil, nil
}

func (f *fakeTenantCommissionRulesRepo) Upsert(ctx context.Context, tenantID string, rules []commission.Rule) error {
	if f.upsertFunc != nil {
		return f.upsertFunc(ctx, tenantID, rules)
	}
	return nil
}

// newCommissionRulesRouter cria um roteador gin de testes com as rotas de commission-rules.
func newCommissionRulesRouter(repo repositories.TenantCommissionRulesRepository) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	svc := service.NewCommissionRulesService(repo)
	h := NewCommissionRulesHandler(svc)
	r.GET("/commission-rules", h.Get)
	r.PUT("/commission-rules", h.Update)
	return r
}

// regrasPadrao retorna as 6 roles com percentuais que somam 100%.
func regrasPadrao(tenantID string) []commission.Rule {
	return []commission.Rule{
		{TenantID: tenantID, Role: commission.RoleCaptador, DefaultPercentage: 20},
		{TenantID: tenantID, Role: commission.RoleCoCaptador, DefaultPercentage: 10},
		{TenantID: tenantID, Role: commission.RoleVisitador, DefaultPercentage: 10},
		{TenantID: tenantID, Role: commission.RoleAtendente, DefaultPercentage: 10},
		{TenantID: tenantID, Role: commission.RoleFechamento, DefaultPercentage: 10},
		{TenantID: tenantID, Role: commission.RoleImobiliaria, DefaultPercentage: 40},
	}
}

// ─── Testes de Get ────────────────────────────────────────────────────────────

func TestCommissionRulesGet_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-cr-1"
	repo := &fakeTenantCommissionRulesRepo{
		listFunc: func(ctx context.Context, tid string) ([]commission.Rule, error) {
			require.Equal(t, tenantID, tid)
			return regrasPadrao(tid), nil
		},
	}
	r := newCommissionRulesRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commission-rules", nil)
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestCommissionRulesGet_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTenantCommissionRulesRepo{}
	r := newCommissionRulesRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commission-rules", nil)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert – sem tenant retorna 403
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCommissionRulesGet_ErroRepo(t *testing.T) {
	// Arrange
	repo := &fakeTenantCommissionRulesRepo{
		listFunc: func(ctx context.Context, tid string) ([]commission.Rule, error) {
			return nil, errors.New("db error")
		},
	}
	r := newCommissionRulesRouter(repo)

	req := httptest.NewRequest(http.MethodGet, "/commission-rules", nil)
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert – erro interno
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
}

// ─── Testes de Update ─────────────────────────────────────────────────────────

func TestCommissionRulesUpdate_Success(t *testing.T) {
	// Arrange
	tenantID := "tenant-cr-2"
	repo := &fakeTenantCommissionRulesRepo{
		upsertFunc: func(ctx context.Context, tid string, rules []commission.Rule) error {
			require.Equal(t, tenantID, tid)
			return nil
		},
		listFunc: func(ctx context.Context, tid string) ([]commission.Rule, error) {
			return regrasPadrao(tid), nil
		},
	}
	r := newCommissionRulesRouter(repo)

	// Body com 6 roles que somam 100%
	body := map[string]interface{}{
		"rules": []map[string]interface{}{
			{"role": "captador", "default_percentage": 20},
			{"role": "co_captador", "default_percentage": 10},
			{"role": "visitador", "default_percentage": 10},
			{"role": "atendente", "default_percentage": 10},
			{"role": "fechamento", "default_percentage": 10},
			{"role": "imobiliaria", "default_percentage": 40},
		},
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/commission-rules", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), tenantID)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusOK, rec.Code)
}

func TestCommissionRulesUpdate_SemTenant(t *testing.T) {
	// Arrange
	repo := &fakeTenantCommissionRulesRepo{}
	r := newCommissionRulesRouter(repo)

	body := map[string]interface{}{"rules": []map[string]interface{}{{"role": "imobiliaria", "default_percentage": 100}}}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/commission-rules", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert
	assert.Equal(t, http.StatusForbidden, rec.Code)
}

func TestCommissionRulesUpdate_BodyInvalido(t *testing.T) {
	// Arrange
	repo := &fakeTenantCommissionRulesRepo{}
	r := newCommissionRulesRouter(repo)

	req := httptest.NewRequest(http.MethodPut, "/commission-rules", bytes.NewReader([]byte("not-json")))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-x")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert – JSON inválido retorna 400
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}

func TestCommissionRulesUpdate_ValidacaoFalha(t *testing.T) {
	// Arrange: captador sem imobiliaria → "imobiliaria role is required" → erro de validação
	repo := &fakeTenantCommissionRulesRepo{
		listFunc: func(ctx context.Context, tid string) ([]commission.Rule, error) {
			return regrasPadrao(tid), nil
		},
	}
	r := newCommissionRulesRouter(repo)

	// Apenas captador (non-agency), sem imobiliaria → validação falha
	body := map[string]interface{}{
		"rules": []map[string]interface{}{
			{"role": "captador", "default_percentage": 100},
		},
	}
	bodyBytes, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/commission-rules", bytes.NewReader(bodyBytes))
	req.Header.Set("Content-Type", "application/json")
	ctx := pkgctx.WithTenantID(req.Context(), "tenant-y")
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	// Act
	r.ServeHTTP(rec, req)

	// Assert – imobiliaria ausente retorna 400 (ValidationError)
	assert.Equal(t, http.StatusBadRequest, rec.Code)
}
