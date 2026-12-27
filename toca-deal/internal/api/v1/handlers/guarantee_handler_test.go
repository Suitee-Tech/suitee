package handlers_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-deal/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/bureau"
	"github.com/oginoino/toca/toca-deal/internal/guarantee/provider"
	service "github.com/oginoino/toca/toca-deal/internal/services"
	"github.com/stretchr/testify/require"
)

type stubPermProvider struct {
	perms map[string]bool
}

func (s stubPermProvider) GetRolesMap(_ context.Context, _, perm string) (map[string]bool, error) {
	if s.perms[perm] {
		return map[string]bool{"gestor": true}, nil
	}
	return map[string]bool{}, nil
}

type stubGuaranteeRepoForHandler struct {
	active *guarantee.Guarantee
}

func (r *stubGuaranteeRepoForHandler) GetActiveByDeal(_ context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	if r.active != nil && r.active.TenantID == tenantID && r.active.DealID == dealID {
		cp := *r.active
		return &cp, nil
	}
	return nil, nil
}
func (r *stubGuaranteeRepoForHandler) GetActiveByDealService(ctx context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	return r.GetActiveByDeal(ctx, tenantID, dealID)
}
func (r *stubGuaranteeRepoForHandler) GetActiveByContract(context.Context, string, string) (*guarantee.Guarantee, error) {
	return nil, nil
}
func (r *stubGuaranteeRepoForHandler) ListHistoryByDeal(context.Context, string, string) ([]*guarantee.Guarantee, error) {
	return nil, nil
}
func (r *stubGuaranteeRepoForHandler) ReplaceActive(_ context.Context, g *guarantee.Guarantee, _ string) error {
	cp := *g
	cp.IsActive = true
	cp.Version = 1
	r.active = &cp
	return nil
}
func (r *stubGuaranteeRepoForHandler) UpdateActive(_ context.Context, g *guarantee.Guarantee, expectedVersion int) error {
	if r.active == nil || r.active.Version != expectedVersion {
		return guarantee.ErrConflict
	}
	cp := *g
	cp.Version = expectedVersion + 1
	r.active = &cp
	g.Version = cp.Version
	return nil
}
func (r *stubGuaranteeRepoForHandler) BindContract(context.Context, string, string, string, guarantee.WorkflowStatus) error {
	return nil
}
func (r *stubGuaranteeRepoForHandler) RepointContract(context.Context, string, string, string) error {
	return nil
}
func (r *stubGuaranteeRepoForHandler) SupersedeForContract(context.Context, string, string, string) error {
	return nil
}
func (r *stubGuaranteeRepoForHandler) ListExpiringService(context.Context, string, string, string, int) ([]*guarantee.Guarantee, error) {
	return nil, nil
}
func (r *stubGuaranteeRepoForHandler) UpdateExpiryStateService(context.Context, *guarantee.Guarantee, int) error {
	return nil
}

type stubDealRepoForGuaranteeHandler struct {
	deal.Repository
	d *deal.Deal
}

func (s stubDealRepoForGuaranteeHandler) GetByID(_ context.Context, tenantID, id string) (*deal.Deal, error) {
	if s.d != nil && s.d.TenantID == tenantID && s.d.ID == id {
		return s.d, nil
	}
	return nil, nil
}

func TestGuaranteeHandler_RBACAndTenantAndValidation(t *testing.T) {
	gin.SetMode(gin.TestMode)
	gRepo := &stubGuaranteeRepoForHandler{
		active: &guarantee.Guarantee{
			ID: "g-1", TenantID: "t-1", DealID: "d-1", Type: guarantee.TypeSeguroFianca,
			WorkflowStatus: guarantee.StatusAprovada, IsActive: true, Version: 1,
		},
	}
	dRepo := stubDealRepoForGuaranteeHandler{d: &deal.Deal{ID: "d-1", TenantID: "t-1", Type: deal.TypeRent, Value: 3200}}
	svc := service.NewGuaranteeService(gRepo, dRepo, nil, provider.NewRegistry(), bureau.NewRegistry())

	// Missing tenant -> 401
	rNoTenant := gin.New()
	hNoPerm := handlers.NewGuaranteeHandler(svc, nil).WithPermissionProvider(stubPermProvider{perms: map[string]bool{}})
	rNoTenant.GET("/deals/:id/guarantee", hNoPerm.GetForDeal)
	w := httptest.NewRecorder()
	rNoTenant.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/deals/d-1/guarantee", nil))
	require.Equal(t, http.StatusUnauthorized, w.Code)

	// Activate without approval permission -> 403
	rForbidden := gin.New()
	rForbidden.Use(func(c *gin.Context) {
		ctx := pkgctx.WithTenantID(c.Request.Context(), "t-1")
		ctx = pkgctx.WithAccountID(ctx, "u-1")
		c.Request = c.Request.WithContext(ctx)
		c.Set("tenant_id", "t-1")
		c.Set("functional_role", "corretor")
		c.Next()
	})
	rForbidden.POST("/deals/:id/guarantee/activate", hNoPerm.Activate)
	body, _ := json.Marshal(map[string]any{"policy_or_ref": "AP-1"})
	w = httptest.NewRecorder()
	rForbidden.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/deals/d-1/guarantee/activate", bytes.NewReader(body)))
	require.Equal(t, http.StatusForbidden, w.Code)

	// Activate with deals:approve -> 200
	hApprover := handlers.NewGuaranteeHandler(svc, nil).WithPermissionProvider(stubPermProvider{perms: map[string]bool{"deals:approve": true}})
	rOk := gin.New()
	rOk.Use(func(c *gin.Context) {
		ctx := pkgctx.WithTenantID(c.Request.Context(), "t-1")
		ctx = pkgctx.WithAccountID(ctx, "u-approver")
		c.Request = c.Request.WithContext(ctx)
		c.Set("tenant_id", "t-1")
		c.Set("functional_role", "gestor")
		c.Next()
	})
	rOk.POST("/deals/:id/guarantee/activate", hApprover.Activate)
	w = httptest.NewRecorder()
	rOk.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/deals/d-1/guarantee/activate", bytes.NewReader(body)))
	require.Equal(t, http.StatusOK, w.Code)
	require.Equal(t, guarantee.StatusGarantiaAtiva, gRepo.active.WorkflowStatus)

	// Re-activating an already active guarantee -> 422 (ErrTransition)
	w = httptest.NewRecorder()
	rOk.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/deals/d-1/guarantee/activate", bytes.NewReader(body)))
	require.Equal(t, http.StatusUnprocessableEntity, w.Code)
}
