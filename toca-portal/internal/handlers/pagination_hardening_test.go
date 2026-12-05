package handlers

import (
	"encoding/json"
	"net/http"
	"testing"

	service "github.com/oginoino/toca/toca-portal/internal/services"
)

func TestStatsAndSync_ZeroLimitNormalizesPagination(t *testing.T) {
	integRepo := newFakeIntegrationRepo()
	leadRepo := newFakeLeadRepo()
	syncRepo := newFakeSyncRepo()
	p0SeedTwoTenants(integRepo)

	statsH := NewStatsHandler(service.NewIntegrationService(integRepo, ""), leadRepo)
	engine := newP0SyncEngine(t, integRepo, syncRepo)
	engine.GET("/api/v1/portal-stats/leads", statsH.PortalLeads)
	engine.GET("/api/v1/integrations/:id/leads", statsH.LeadsByIntegration)

	for _, path := range []string{
		"/api/v1/portal-stats/leads?limit=0",
		"/api/v1/integrations/" + p0OwnIntegID + "/leads?limit=0",
		"/api/v1/integrations/" + p0OwnIntegID + "/syncs?limit=0",
	} {
		w := p0TenantRequest(t, engine, http.MethodGet, path, p0AttackerTenant, "")
		if w.Code != http.StatusOK {
			t.Fatalf("%s returned %d body=%s", path, w.Code, w.Body.String())
		}
		var env struct {
			Meta struct {
				Limit int `json:"limit"`
			} `json:"meta"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
			t.Fatalf("%s unmarshal: %v", path, err)
		}
		if env.Meta.Limit != 20 {
			t.Fatalf("%s expected normalized limit=20 on limit=0, got %d", path, env.Meta.Limit)
		}
	}
}
