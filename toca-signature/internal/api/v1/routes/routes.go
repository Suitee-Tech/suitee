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
