package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca-auth/internal/service"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
)

type handlerAnalysisPolicyRepo struct{}

func (handlerAnalysisPolicyRepo) GetAnalysisPolicy(context.Context, string) (tenantsettings.AnalysisPolicy, bool, error) {
	return tenantsettings.AnalysisPolicy{}, false, nil
}

func (handlerAnalysisPolicyRepo) UpsertAnalysisPolicy(_ context.Context, _ string, inherit bool, rules tenantsettings.AnalysisPolicyRules, updatedBy string) (tenantsettings.AnalysisPolicy, error) {
	p := tenantsettings.DefaultAnalysisPolicy()
	p.Revision = 1
	p.SpouseInheritsPrincipal = inherit
	p.Rules = rules
	p.UpdatedBy = updatedBy
	p.Source = "tenant_settings"
	return p, nil
}

func (handlerAnalysisPolicyRepo) UpsertAnalysisPolicyScope(_ context.Context, _ string, dealType string, inherit bool, rules tenantsettings.AnalysisRoleRules, updatedBy string) (tenantsettings.AnalysisPolicy, error) {
	p := tenantsettings.DefaultAnalysisPolicy()
	p.Revision = 1
	p.SpouseInheritsByDealType[dealType] = inherit
	p.Rules[dealType] = rules
	p.UpdatedBy = updatedBy
	p.Source = "tenant_settings"
	return p, nil
}

func TestAnalysisPolicyInternalEndpointRequiresInternalKey(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", "analysis-test-key")
	handler := NewAnalysisPolicyHandler(service.NewAnalysisPolicyService(handlerAnalysisPolicyRepo{}))
	router := gin.New()
	router.GET("/internal/tenants/:tenant_id/analysis-policy", pkgAuth.RequireInternalKey(), handler.GetInternal)

	unauthorized := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/internal/tenants/11111111-1111-1111-1111-111111111111/analysis-policy", nil)
	router.ServeHTTP(unauthorized, req)
	if unauthorized.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", unauthorized.Code)
	}

	authorized := httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/internal/tenants/11111111-1111-1111-1111-111111111111/analysis-policy", nil)
	req.Header.Set("X-Internal-Key", "analysis-test-key")
	router.ServeHTTP(authorized, req)
	if authorized.Code != http.StatusOK || !strings.Contains(authorized.Body.String(), `"spouse_inherits_principal":true`) {
		t.Fatalf("status = %d body=%s", authorized.Code, authorized.Body.String())
	}
}
