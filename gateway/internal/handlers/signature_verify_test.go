package handlers_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/handlers"
	gwmw "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"
)

func TestGatewayForwardsPublicSignatureVerifyWithoutAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)

	var capturedPath string
	sigUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capturedPath = r.URL.Path
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"success":true}`))
	}))
	defer sigUpstream.Close()

	cfg := gwconfig.Config{
		SignatureServiceURL: sigUpstream.URL,
		FinancialServiceURL: sigUpstream.URL,
		PlanAccessEnabled:   true,
	}

	r := gin.New()
	r.Use(gwmw.RejectInternalPaths())
	pxy := proxy.New()
	handlers.RegisterSignature(r, cfg, pxy)

	gw := httptest.NewServer(r)
	defer gw.Close()

	const id = "6b46de4a-c848-4a06-bf26-5110fd61d49a"
	resp, err := gw.Client().Get(gw.URL + "/api/v1/public/signature/verify/" + id)
	if err != nil {
		t.Fatalf("GET verify failed: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200 (public verify must bypass plan auth)", resp.StatusCode)
	}
	wantPath := "/public/signature/verify/" + id
	if capturedPath != wantPath {
		t.Fatalf("forwarded path = %q, want %q", capturedPath, wantPath)
	}
}
