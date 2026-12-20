package handlers

import (
	"net"
	"net/url"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
)

// ConfigHandler exposes the active signature provider configuration and
// webhook URL so operators can inspect Documenso or Clicksign wiring.
type ConfigHandler struct {
	creds credential.CredentialProvider
}

func NewConfigHandler(creds credential.CredentialProvider) *ConfigHandler {
	return &ConfigHandler{creds: creds}
}

type SignatureConfig struct {
	Provider                 string `json:"provider"`
	WebhookURL               string `json:"webhook_url"`
	WebhookManagedInternally bool   `json:"webhook_managed_internally,omitempty"`
	Environment              string `json:"environment"`
	BaseURL                  string `json:"base_url"`
	HasToken                 bool   `json:"has_token"`
	HasSecret                bool   `json:"has_secret"`
}

func isInternalWebhookURL(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Hostname() == "" {
		return true
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") || !strings.Contains(host, ".") {
		return true
	}
	if ip := net.ParseIP(host); ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast()) {
		return true
	}
	return false
}

// Get godoc
// @Summary  Get signature integration config
// @Description  Returns the active signature provider, webhook URL, and summary
// @Description  of configured credentials. No secret values are returned.
// @Tags         signature
// @Security     BearerAuth
// @Produce      json
// @Success      200 {object} response.Response{data=SignatureConfig}
// @Router       /signature/config [get]
func (h *ConfigHandler) Get(c *gin.Context) {
	provider := strings.ToLower(strings.TrimSpace(os.Getenv("SIGNATURE_PROVIDER")))
	if provider == "" {
		provider = "clicksign"
	}
	if provider == "documenso" {
		baseURL := strings.TrimSpace(os.Getenv("DOCUMENSO_PUBLIC_URL"))
		if baseURL == "" {
			baseURL = strings.TrimSpace(os.Getenv("DOCUMENSO_BASE_URL"))
		}
		gw := strings.TrimRight(strings.TrimSpace(os.Getenv("PUBLIC_GATEWAY_URL")), "/")
		envLabel := "self-hosted"
		lowerURL := strings.ToLower(baseURL)
		if lowerURL == "" || strings.Contains(lowerURL, "localhost") || strings.Contains(lowerURL, "127.0.0.1") || strings.Contains(lowerURL, "documenso:") {
			envLabel = "local"
		}
		webhookURL := strings.TrimSpace(os.Getenv("DOCUMENSO_BOOTSTRAP_WEBHOOK_URL"))
		if webhookURL == "" && gw != "" {
			webhookURL = gw + "/webhooks/documenso"
		}
		webhookInternal := false
		if webhookURL != "" && isInternalWebhookURL(webhookURL) {
			webhookURL = ""
			webhookInternal = true
		}
		if isInternalWebhookURL(baseURL) {
			baseURL = ""
		}
		cfg := SignatureConfig{
			Provider:                 "documenso",
			WebhookURL:               webhookURL,
			WebhookManagedInternally: webhookInternal,
			Environment:              envLabel,
			BaseURL:                  baseURL,
			HasToken:                 strings.TrimSpace(os.Getenv("DOCUMENSO_API_KEY")) != "",
			HasSecret:                strings.TrimSpace(os.Getenv("DOCUMENSO_WEBHOOK_SECRET")) != "",
		}
		response.Success(c, "Signature configuration", cfg)
		return
	}

	cfg := SignatureConfig{
		Provider:   "clicksign",
		WebhookURL: clicksign.PublicWebhookURL(),
	}
	tenantID, _ := pkgcontext.GetTenantID(c.Request.Context())
	creds, err := h.creds.Get(c.Request.Context(), tenantID)
	if err == nil && creds != nil {
		cfg.Environment = creds.Environment
		cfg.BaseURL = creds.BaseURL
		cfg.HasToken = creds.AccessToken != ""
		cfg.HasSecret = creds.WebhookSecret != ""
	}
	response.Success(c, "Signature configuration", cfg)
}
