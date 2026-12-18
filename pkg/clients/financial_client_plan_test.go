package clients

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestFinancialClient_EnsureFeatureAndEnsureQuota(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "tenant-1", r.URL.Query().Get("tenant_id"))
		switch r.URL.Path {
		case "/api/v1/financial/internal/platform-subscription/access":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"access_control_enabled": true,
					"entitled":               true,
					"status":                 "ACTIVE",
					"features":               []string{"crm", "finance"},
				},
			})
		case "/api/v1/financial/internal/platform-subscription/quota-check":
			resource := r.URL.Query().Get("resource")
			allowed := resource != "leads"
			reason := ""
			if !allowed {
				reason = "limit_reached"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"allowed":   allowed,
					"resource":  resource,
					"used":      200,
					"limit":     200,
					"status":    "ACTIVE",
					"plan_tier": "starter",
					"reason":    reason,
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	fc := &FinancialClient{BaseClient: NewBaseClient(srv.URL)}
	ctx := context.Background()

	require.NoError(t, fc.EnsureFeature(ctx, "tenant-1", "crm"))

	err := fc.EnsureFeature(ctx, "tenant-1", "intelligence")
	denied, ok := AsPlanDeniedError(err)
	require.True(t, ok)
	require.Equal(t, http.StatusForbidden, denied.StatusCode)
	require.Equal(t, "plan_upgrade_required", denied.Code)

	require.NoError(t, fc.EnsureQuota(ctx, "tenant-1", "users"))

	qErr := fc.EnsureQuota(ctx, "tenant-1", "leads")
	qDenied, ok := AsPlanDeniedError(qErr)
	require.True(t, ok)
	require.Equal(t, http.StatusForbidden, qDenied.StatusCode)
	require.Equal(t, "plan_limit_reached", qDenied.Code)
	require.Equal(t, 200, qDenied.Used)
	require.Equal(t, 200, qDenied.Limit)
}

func TestFinancialClient_UnconfiguredAllowsWithoutError(t *testing.T) {
	fc := &FinancialClient{BaseClient: NewBaseClient("")}
	require.NoError(t, fc.EnsureFeature(context.Background(), "tenant-1", "mcp"))
	require.NoError(t, fc.EnsureQuota(context.Background(), "tenant-1", "leads"))
}
