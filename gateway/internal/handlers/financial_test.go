package handlers

import (
	"testing"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// TestRegisterFinancialProxiesFinancialPreview guards against the gateway
// refactor regression where /api/v1/financial-preview/* was never wired to
// toca-financial, making the Esteira "Financeiro (Prévia)" tab return 404.
func TestRegisterFinancialProxiesFinancialPreview(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	RegisterFinancial(r, gwconfig.Config{FinancialServiceURL: "http://financial.test"}, proxy.New())

	registered := make(map[string]bool)
	for _, route := range r.Routes() {
		registered[route.Path] = true
	}

	want := []string{
		"/api/v1/financial-preview",
		"/api/v1/financial-preview/*path",
	}
	for _, path := range want {
		if !registered[path] {
			t.Errorf("gateway does not proxy %q to the financial service; financial-preview requests would 404", path)
		}
	}
}
