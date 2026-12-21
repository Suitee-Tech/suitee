package clients

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAuthClientGetAnalysisPolicyCachesAndServesStale(t *testing.T) {
	calls := 0
	fail := false
	policy := DefaultAnalysisPolicy()
	policy.Revision = 3
	policy.Source = "tenant_settings"

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if fail {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		if r.Header.Get("X-Internal-Key") != "test-key" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.URL.Path != "/api/v1/auth/internal/tenants/11111111-1111-1111-1111-111111111111/analysis-policy" {
			http.Error(w, "wrong path", http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"data": policy})
	}))
	defer server.Close()

	t.Setenv("INTERNAL_API_KEY", "test-key")
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	client := NewAuthClient()
	client.BaseClient = NewBaseClient(server.URL)
	client.approvalCacheTTL = 5 * time.Minute
	client.approvalStaleTTL = time.Hour
	client.now = func() time.Time { return now }

	got, err := client.GetAnalysisPolicy(context.Background(), "11111111-1111-1111-1111-111111111111")
	if err != nil || got.ResolutionSource != ApprovalPolicyResolutionRemote || calls != 1 {
		t.Fatalf("first fetch: got=%+v err=%v calls=%d", got, err, calls)
	}

	got, err = client.GetAnalysisPolicy(context.Background(), "11111111-1111-1111-1111-111111111111")
	if err != nil || got.ResolutionSource != ApprovalPolicyResolutionCache || calls != 1 {
		t.Fatalf("cache hit: got=%+v err=%v calls=%d", got, err, calls)
	}

	now = now.Add(6 * time.Minute)
	fail = true
	got, err = client.GetAnalysisPolicy(context.Background(), "11111111-1111-1111-1111-111111111111")
	if err != nil || got.ResolutionSource != ApprovalPolicyResolutionStaleCache || calls < 2 {
		t.Fatalf("stale fallback: got=%+v err=%v calls=%d", got, err, calls)
	}
}
