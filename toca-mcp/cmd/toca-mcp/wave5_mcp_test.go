package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/mark3labs/mcp-go/mcp"
	"github.com/mark3labs/mcp-go/server"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	appCtx "github.com/oginoino/toca/pkg/context"
)

type denyAIUseTestPermProvider struct{}

func (denyAIUseTestPermProvider) GetRolesMap(_ context.Context, _ string, _ string) (map[string]bool, error) {
	return map[string]bool{}, nil
}

func TestMCPMiddleware_RejectsClienteAndMissingAIUse(t *testing.T) {
	assinador := iniciarJWKSDeTeste(t)

	srvCliente := httptest.NewServer(newRouter(newMCPSSEServer(server.NewMCPServer("t", "1.0.0")), allowAllMCPTestPermProvider{}))
	t.Cleanup(srvCliente.Close)

	req, _ := http.NewRequest(http.MethodGet, srvCliente.URL+"/mcp/sse", nil)
	req.Header.Set("Authorization", "Bearer "+assinador.token(t, func(c *pkgAuth.Claims) {
		c.AppMetadata = &pkgAuth.AppMetadata{TenantID: "tenant-a", FunctionalRole: "cliente"}
	}))
	resp, err := srvCliente.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("cliente must receive 403 on /mcp/sse, got %d", resp.StatusCode)
	}

	srvNoPerm := httptest.NewServer(newRouter(newMCPSSEServer(server.NewMCPServer("t", "1.0.0")), denyAIUseTestPermProvider{}))
	t.Cleanup(srvNoPerm.Close)

	req2, _ := http.NewRequest(http.MethodGet, srvNoPerm.URL+"/mcp/sse", nil)
	req2.Header.Set("Authorization", "Bearer "+assinador.token(t, nil))
	resp2, err := srvNoPerm.Client().Do(req2)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp2.Body.Close()
	if resp2.StatusCode != http.StatusForbidden {
		t.Fatalf("caller without ai:use must receive 403 on /mcp/sse, got %d", resp2.StatusCode)
	}
}

func TestRankFromVerifiedClaimsWithBase_CustomProfileInheritsBaseRole(t *testing.T) {
	if got := rankFromVerifiedClaimsWithBase("authenticated", "member", "cr_custom_123", "gestor"); got != 3 {
		t.Fatalf("custom profile based on gestor expected rank 3, got %d", got)
	}
	if got := rankFromVerifiedClaimsWithBase("authenticated", "member", "cr_custom_999", "financeiro"); got != 1 {
		t.Fatalf("custom profile based on financeiro expected rank 1, got %d", got)
	}
}

func TestDashboardResource_EnforcesResourcePermissionsAndToolValidation(t *testing.T) {
	// Parceiro (rank 1, not in dashboard allowedFunctionalRoles) must be denied.
	parceiroCtx := context.WithValue(context.Background(), userRankKey, 1)
	parceiroCtx = context.WithValue(parceiroCtx, userRoleKey, "parceiro")
	if err := checkToolPermission(parceiroCtx, "toca://crm/dashboard", resourcePermissions["toca://crm/dashboard"]); err == nil {
		t.Fatal("expected parceiro to be denied toca://crm/dashboard")
	}

	// Recursive masked value rejection catches nested masked PII in qualification_json.
	args := map[string]any{
		"qualification_json": map[string]any{"nested": map[string]any{"cpf": "***8900"}},
	}
	if reason := rejectMaskedLeadArgs(args, "qualification_json"); reason == "" {
		t.Fatal("expected recursive masked placeholder check to reject nested ***8900")
	}

	// pickAllowedArgs strips arbitrary unallowlisted fields.
	clean := pickAllowedArgs(map[string]any{"name": "Casa", "tenant_id": "forged", "extra": 123}, "name")
	if len(clean) != 1 || clean["name"] != "Casa" {
		t.Fatalf("expected only allowlisted keys, got %#v", clean)
	}

	// search_properties rejects fractional min_bedrooms instead of truncating.
	s := server.NewMCPServer("t", "1.0.0")
	registerCoreToolsAndResources(s, "http://127.0.0.1:1")
	sp := s.ListTools()["search_properties"]
	res, err := sp.Handler(context.Background(), mcp.CallToolRequest{
		Params: mcp.CallToolParams{
			Name:      "search_properties",
			Arguments: map[string]any{"min_bedrooms": 1.5},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.IsError || !strings.Contains(textoDoResultado(t, res), "min_bedrooms") {
		t.Fatalf("expected error on fractional min_bedrooms, got %#v", res)
	}
}

func TestNewMCPCorePermissionClient_UsesGatewayFallbackAndForwardsTenant(t *testing.T) {
	t.Setenv("CORE_SERVICE_URL", "")
	var gotPath, gotTenant, gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotTenant = r.Header.Get("X-Tenant-Id")
		gotAuth = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"functional_role":"corretor","profile":"member","permissions":["ai:use"]}`))
	}))
	defer srv.Close()

	client := newMCPCorePermissionClient(srv.URL)
	ctx := appCtx.WithTenantID(context.Background(), "tenant-mcp")
	ctx = appCtx.WithAuthToken(ctx, "jwt-abc")

	perms, err := client.GetMyPermissions(ctx)
	if err != nil {
		t.Fatalf("GetMyPermissions via gateway fallback: %v", err)
	}
	if gotPath != "/api/v1/me/permissions" || gotTenant != "tenant-mcp" || gotAuth != "Bearer jwt-abc" {
		t.Fatalf("unexpected gateway request headers/path: path=%q tenant=%q auth=%q", gotPath, gotTenant, gotAuth)
	}
	if len(perms.Permissions) != 1 || perms.Permissions[0] != "ai:use" {
		t.Fatalf("unexpected permissions: %#v", perms)
	}
}
