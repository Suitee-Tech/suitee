package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
)

type spyCredProvider struct {
	gotTenantID string
	creds       *credential.Credentials
}

func (s *spyCredProvider) Get(_ context.Context, tenantID string) (*credential.Credentials, error) {
	s.gotTenantID = tenantID
	return s.creds, nil
}

func TestConfigHandler_DocumensoHidesInternalWebhookURL(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("SIGNATURE_PROVIDER", "documenso")
	t.Setenv("DOCUMENSO_PUBLIC_URL", "https://sign.suitee.com.br")
	t.Setenv("DOCUMENSO_BOOTSTRAP_WEBHOOK_URL", "http://toca-signature.suitee.local:8093/webhooks/documenso")
	t.Setenv("DOCUMENSO_API_KEY", "tok")
	t.Setenv("DOCUMENSO_WEBHOOK_SECRET", "sec")

	r := gin.New()
	r.GET("/config", NewConfigHandler(nil).Get)

	req := httptest.NewRequest(http.MethodGet, "/config", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	var env struct {
		Data SignatureConfig `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if env.Data.WebhookURL != "" {
		t.Fatalf("expected internal webhook URL hidden, got %q", env.Data.WebhookURL)
	}
	if !env.Data.WebhookManagedInternally {
		t.Fatalf("expected webhook_managed_internally=true")
	}
	if env.Data.BaseURL != "https://sign.suitee.com.br" {
		t.Fatalf("unexpected base_url %q", env.Data.BaseURL)
	}
}

func TestConfigHandler_DocumensoExposesPublicWebhookURL(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("SIGNATURE_PROVIDER", "documenso")
	t.Setenv("DOCUMENSO_PUBLIC_URL", "https://sign.suitee.com.br")
	t.Setenv("DOCUMENSO_BOOTSTRAP_WEBHOOK_URL", "")
	t.Setenv("PUBLIC_GATEWAY_URL", "https://api.suitee.com.br")

	r := gin.New()
	r.GET("/config", NewConfigHandler(nil).Get)

	req := httptest.NewRequest(http.MethodGet, "/config", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	var env struct {
		Data SignatureConfig `json:"data"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &env)
	if env.Data.WebhookURL != "https://api.suitee.com.br/webhooks/documenso" || env.Data.WebhookManagedInternally {
		t.Fatalf("unexpected public webhook config: %+v", env.Data)
	}
}

func TestConfigHandler_ClicksignUsesContextTenantID(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("SIGNATURE_PROVIDER", "clicksign")
	spy := &spyCredProvider{
		creds: &credential.Credentials{Environment: "production", AccessToken: "abc"},
	}

	r := gin.New()
	r.GET("/config", func(c *gin.Context) {
		c.Request = c.Request.WithContext(pkgcontext.WithTenantID(c.Request.Context(), "tenant-xyz"))
		NewConfigHandler(spy).Get(c)
	})

	req := httptest.NewRequest(http.MethodGet, "/config", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if spy.gotTenantID != "tenant-xyz" {
		t.Fatalf("got tenantID=%q, want tenant-xyz", spy.gotTenantID)
	}
}
