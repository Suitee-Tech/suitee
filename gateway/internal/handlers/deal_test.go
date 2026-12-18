package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// TestRegisterDealProxiesChecklistTemplates guards against the gateway
// whitelist missing /api/v1/checklist-templates — when the route is absent,
// the Esteira Documentation tab silently falls back to the bundled kit set
// and backend-side kit configuration (form-only CPF/telefone etc.) never
// reaches operators.
func TestRegisterDealProxiesChecklistTemplates(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterDeal(r, gwconfig.Config{DealServiceURL: "http://deal.test"}, proxy.New())

	registered := make(map[string]bool)
	for _, route := range r.Routes() {
		registered[route.Path] = true
	}

	want := []string{
		"/api/v1/checklist-templates",
		"/api/v1/checklist-templates/*path",
	}
	for _, path := range want {
		if !registered[path] {
			t.Errorf("gateway does not proxy %q to the deal service; checklist-templates requests would 404", path)
		}
	}
}

func TestRegisterDeal_GatesTrailingSlashSignatureAndExtractionRoutes(t *testing.T) {
	gin.SetMode(gin.TestMode)
	fin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"success": true,
			"data": map[string]any{
				"access_control_enabled": true,
				"entitled":               true,
				"status":                 "ACTIVE",
				"features":               []string{"crm", "contracts", "documents"},
				"plan":                   map[string]any{"tier": "starter"},
			},
		})
	}))
	defer fin.Close()

	dealBackend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer dealBackend.Close()

	r := gin.New()
	RegisterDeal(r, gwconfig.Config{
		DealServiceURL:      dealBackend.URL,
		FinancialServiceURL: fin.URL,
		PlanAccessEnabled:   true,
	}, proxy.New())
	gw := httptest.NewServer(r)
	defer gw.Close()

	for _, tc := range []struct {
		method string
		path   string
		want   int
	}{
		{http.MethodPost, "/api/v1/contracts/c1/send-for-signature/", http.StatusForbidden},
		{http.MethodPost, "/api/v1/documents/d1/extract", http.StatusForbidden},
		{http.MethodPost, "/api/v1/deals/deal1/parties/p1/apply-extraction/", http.StatusForbidden},
		{http.MethodGet, "/api/v1/contracts/c1/signed-file", http.StatusOK},
	} {
		req, err := http.NewRequest(tc.method, gw.URL+tc.path, nil)
		if err != nil {
			t.Fatalf("new request: %v", err)
		}
		req.Header.Set("Authorization", "Bearer starter-token")
		resp, err := gw.Client().Do(req)
		if err != nil {
			t.Fatalf("do request: %v", err)
		}
		resp.Body.Close()
		if resp.StatusCode != tc.want {
			t.Errorf("%s %s = %d, want %d", tc.method, tc.path, resp.StatusCode, tc.want)
		}
	}
}
