package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	appCtx "github.com/oginoino/toca/pkg/context"
)

func TestInternalOrMiddleware_InvalidKeyReturns401AndRateLimits(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", "expected-secret-key-0123456789abcdef")
	defer SetAdminRateLimitForTest(2)()

	r := gin.New()
	r.Use(InternalOrMiddleware(Config{}))
	r.GET("/ping", func(c *gin.Context) { c.Status(http.StatusOK) })

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodGet, "/ping", nil)
		req.RemoteAddr = "198.51.100.10:1234"
		req.Header.Set("X-Internal-Key", "wrong-key")
		req.Header.Set("Authorization", "Bearer fake.jwt.token")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: got %d, want 401", i+1, w.Code)
		}
	}

	req := httptest.NewRequest(http.MethodGet, "/ping", nil)
	req.RemoteAddr = "198.51.100.10:1234"
	req.Header.Set("X-Internal-Key", "wrong-key")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusForbidden {
		t.Fatalf("3rd attempt after burst: got %d, want 403", w.Code)
	}
}

func TestCorePermissionProvider_RootEmptyFunctionalRoleGetsAdmin(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(clients.MyPermissions{
			FunctionalRole: "",
			Profile:        "owner",
			Permissions:    []string{"ai:use"},
		})
	}))
	defer srv.Close()

	t.Setenv("CORE_SERVICE_URL", srv.URL)
	coreClient := clients.NewCoreClient()
	defer coreClient.Close()

	provider := NewCorePermissionProvider(coreClient)
	ctx := appCtx.WithUserPermission(
		appCtx.WithAuthToken(
			appCtx.WithTenantID(appCtx.WithAccountID(context.Background(), "acc-owner"), "tenant-1"),
			"jwt-tok",
		),
		"owner",
	)
	roles, err := provider.GetRolesMap(ctx, "tenant-1", "ai:use")
	if err != nil {
		t.Fatalf("GetRolesMap returned error: %v", err)
	}
	if !roles["admin"] || !roles["owner"] {
		t.Fatalf("expected owner with empty functional_role to map owner+admin=true, got %#v", roles)
	}
}
