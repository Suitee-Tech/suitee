package handlers

import (
	"context"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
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
	Provider    string `json:"provider"`
	WebhookURL  string `json:"webhook_url"`
	Environment string `json:"environment"`
	BaseURL     string `json:"base_url"`
	HasToken    bool   `json:"has_token"`
	HasSecret   bool   `json:"has_secret"`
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
		if gw == "" {
			gw = "http://localhost:8080"
		}
		envLabel := "self-hosted"
		lowerURL := strings.ToLower(baseURL)
		if lowerURL == "" || strings.Contains(lowerURL, "localhost") || strings.Contains(lowerURL, "127.0.0.1") || strings.Contains(lowerURL, "documenso:") {
			envLabel = "local"
		}
		webhookURL := strings.TrimSpace(os.Getenv("DOCUMENSO_BOOTSTRAP_WEBHOOK_URL"))
		if webhookURL == "" {
			webhookURL = gw + "/webhooks/documenso"
		}
		cfg := SignatureConfig{
			Provider:    "documenso",
			WebhookURL:  webhookURL,
			Environment: envLabel,
			BaseURL:     baseURL,
			HasToken:    strings.TrimSpace(os.Getenv("DOCUMENSO_API_KEY")) != "",
			HasSecret:   strings.TrimSpace(os.Getenv("DOCUMENSO_WEBHOOK_SECRET")) != "",
		}
		response.Success(c, "Signature configuration", cfg)
		return
	}

	cfg := SignatureConfig{
		Provider:   "clicksign",
		WebhookURL: clicksign.PublicWebhookURL(),
	}
	creds, err := h.creds.Get(context.Background(), "")
	if err == nil && creds != nil {
		cfg.Environment = creds.Environment
		cfg.BaseURL = creds.BaseURL
		cfg.HasToken = creds.AccessToken != ""
		cfg.HasSecret = creds.WebhookSecret != ""
	}
	response.Success(c, "Signature configuration", cfg)
}
