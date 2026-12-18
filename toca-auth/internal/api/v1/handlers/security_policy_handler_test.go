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
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

type handlerSecurityPolicyRepo struct {
	policy tenantsettings.SecurityPolicy
	stored bool
}

func (r *handlerSecurityPolicyRepo) GetSecurityPolicy(context.Context, string) (tenantsettings.SecurityPolicy, bool, error) {
	return r.policy, r.stored, nil
}

func (r *handlerSecurityPolicyRepo) UpsertSecurityPolicy(_ context.Context, _ string, require2FA bool, updatedBy string) (tenantsettings.SecurityPolicy, error) {
	r.stored = true
	r.policy = tenantsettings.SecurityPolicy{
		SchemaVersion: tenantsettings.SecurityPolicySchemaVersion,
		Revision:      r.policy.Revision + 1,
		Require2FA:    require2FA,
		UpdatedBy:     updatedBy,
		Source:        "tenant_settings",
	}
	return r.policy, nil
}

func TestSecurityPolicyHandlerGetAndUpdate(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &handlerSecurityPolicyRepo{}
	handler := NewSecurityPolicyHandler(service.NewSecurityPolicyService(repo))

	r := gin.New()
	r.Use(func(c *gin.Context) {
		ctx := pkgcontext.WithTenantID(c.Request.Context(), "11111111-1111-1111-1111-111111111111")
		ctx = pkgcontext.WithAccountID(ctx, "22222222-2222-2222-2222-222222222222")
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.GET("/settings/security-policy", handler.GetCurrent)
	r.PUT("/settings/security-policy", handler.UpdateCurrent)

	// Default false
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/settings/security-policy", nil))
	if rec.Code != http.StatusOK || !containsAll(rec.Body.String(), `"require_2fa":false`, `"source":"platform_default"`) {
		t.Fatalf("unexpected default GET response %d: %s", rec.Code, rec.Body.String())
	}

	// Missing payload
	badRec := httptest.NewRecorder()
	badReq := httptest.NewRequest(http.MethodPut, "/settings/security-policy", strings.NewReader(`{}`))
	badReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on missing require_2fa, got %d: %s", badRec.Code, badRec.Body.String())
	}

	// Enable require_2fa
	putRec := httptest.NewRecorder()
	putReq := httptest.NewRequest(http.MethodPut, "/settings/security-policy", strings.NewReader(`{"require_2fa":true}`))
	putReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK || !containsAll(putRec.Body.String(), `"require_2fa":true`, `"revision":1`, `"source":"tenant_settings"`) {
		t.Fatalf("unexpected PUT response %d: %s", putRec.Code, putRec.Body.String())
	}
}
