package routes

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	_ "github.com/oginoino/toca/toca-signature/docs"
	"github.com/oginoino/toca/toca-signature/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
	"github.com/oginoino/toca/toca-signature/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

// Deps groups the runtime dependencies that need to be wired in main.go and
// passed in here. Keeping it small (rather than re-deriving from cfg/pgDB)
// lets tests construct the router without spinning up Postgres.
type Deps struct {
	Repo            envelope.Repository
	Creds           credential.CredentialProvider
	WebhookService  *service.WebhookService
	EnvelopeService *service.EnvelopeService
}

func SetupRouter(cfg config.BaseConfig, pgDB *database.PostgresDB, deps Deps) *gin.Engine {
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	// Be explicit about which proxies we trust so c.ClientIP() picks the
	// originating client IP from X-Forwarded-For correctly. Default = trust
	// everything (Gin's historical behavior), which keeps the existing
	// gateway → toca-signature hop working. Set TRUSTED_PROXIES to a
	// comma-separated list of CIDRs (e.g. "10.0.0.0/8") to harden in prod.
	if proxies := parseTrustedProxies(); proxies != nil {
		if err := r.SetTrustedProxies(proxies); err != nil {
			logger.Error("Failed to set trusted proxies", map[string]interface{}{"error": err.Error()})
		}
	}
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-signature"))

	r.GET("/metrics", metrics.Handler())

	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-signature"})
	})

	envelopeHandler := handlers.NewEnvelopeHandler(deps.Repo, deps.EnvelopeService)
	webhookHandler := handlers.NewWebhookHandler(deps.WebhookService, deps.Creds, parseAllowedIPs())
	configHandler := handlers.NewConfigHandler(deps.Creds)

	// Public webhook — NO JWT, gated by HMAC + IP allowlist inside the handler.
	r.POST("/webhooks/clicksign", webhookHandler.Receive)

	// Internal routes (X-Internal-Key only) — used by toca-deal SignatureClient.
	internal := r.Group("/api/v1/signature/internal")
	internal.Use(auth.RequireInternalKey())
	{
		internal.GET("/envelopes/by-contract/:contractId", envelopeHandler.GetByContractInternal)
		internal.POST("/envelopes/by-contract/:contractId", envelopeHandler.CreateForContractInternal)
		// Refresh the cached signed-document URL by hitting Clicksign's
		// `GET /envelopes/:id/documents`. Used by the toca-deal
		// backfill (DocumentService.BackfillUnstoredSignedPDFs) to
		// recover documents stuck because the original
		// `envelope_finished` webhook came without the URL ready.
		internal.POST("/envelopes/by-contract/:contractId/refresh-signed-url",
			envelopeHandler.RefreshSignedDocumentURLInternal)
	}

	v1 := r.Group("/api/v1")
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))
	v1.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))

	permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())

	signature := v1.Group("/signature")
	{
		signature.GET("/config",
			auth.RequirePermission(permissionProvider, "contracts:read"),
			configHandler.Get)
		signature.GET("/envelopes",
			auth.RequirePermission(permissionProvider, "contracts:read"),
			envelopeHandler.List)
		signature.GET("/envelopes/:id",
			auth.RequirePermission(permissionProvider, "contracts:read"),
			envelopeHandler.GetByID)
		signature.GET("/envelopes/by-contract/:contractId",
			auth.RequirePermission(permissionProvider, "contracts:read"),
			envelopeHandler.GetByContract)
		signature.GET("/envelopes/:id/events",
			auth.RequirePermission(permissionProvider, "contracts:read"),
			envelopeHandler.ListEvents)
		signature.POST("/envelopes/:id/cancel",
			auth.RequirePermission(permissionProvider, "contracts:write"),
			envelopeHandler.Cancel)
		signature.POST("/envelopes/:id/resend",
			auth.RequirePermission(permissionProvider, "contracts:write"),
			envelopeHandler.Resend)
		signature.POST("/envelopes/:id/reconcile",
			auth.RequirePermission(permissionProvider, "contracts:write"),
			envelopeHandler.Reconcile)
		signature.POST("/envelopes/:id/signers",
			auth.RequirePermission(permissionProvider, "contracts:write"),
			envelopeHandler.AddSigner)
		signature.PATCH("/envelopes/:id/signers/:signerId",
			auth.RequirePermission(permissionProvider, "contracts:write"),
			envelopeHandler.EditSigner)
	}

	return r
}

func parseAllowedIPs() []string {
	raw := os.Getenv("CLICKSIGN_WEBHOOK_ALLOWED_IPS")
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	return strings.Split(raw, ",")
}

// parseTrustedProxies returns the CIDR list to pass to gin.SetTrustedProxies,
// or nil to keep Gin's default (trust all proxies). Set this in prod when the
// container sits behind a known set of proxies/load balancers and you want
// c.ClientIP() to ignore X-Forwarded-For entries injected by anyone else.
func parseTrustedProxies() []string {
	raw := os.Getenv("TRUSTED_PROXIES")
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}
