package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	_ "github.com/oginoino/toca/toca-portal/docs"
	"github.com/oginoino/toca/toca-portal/internal/api/v1/handlers"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(
	cfg config.BaseConfig,
	integHandler *handlers.IntegrationHandler,
	feedHandler *handlers.FeedHandler,
	webhookHandler *handlers.WebhookHandler,
	syncHandler *handlers.SyncHandler,
	statsHandler *handlers.StatsHandler,
) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-portal"))

	r.GET("/metrics", metrics.Handler())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-portal"})
	})

	// ===== PUBLIC ROUTES (no JWT) =====
	// These are accessed by portal crawlers and webhook senders
	public := r.Group("/api/v1/portals")
	{
		// XML Feed endpoint - crawled by portal bots (ZAP, OLX, VivaReal)
		public.GET("/feed/:token", feedHandler.ServeFeed)

		// Webhook receiver for incoming portal leads
		public.POST("/webhook/:integrationID", webhookHandler.ReceiveLead)
	}

	// Swagger (no auth — documentation only)
	r.GET("/api/v1/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// ===== AUTHENTICATED ROUTES (JWT required) =====
	v1 := r.Group("/api/v1")
	v1.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

	// Integration management
	integrations := v1.Group("/integrations")
	{
		integrations.POST("", integHandler.Create)
		integrations.GET("", integHandler.List)
		integrations.GET("/:id", integHandler.GetByID)
		integrations.PUT("/:id", integHandler.Update)
		integrations.DELETE("/:id", integHandler.Delete)
		integrations.POST("/:id/sync", syncHandler.TriggerSync)
		integrations.GET("/:id/syncs", syncHandler.ListSyncs)
		integrations.GET("/:id/leads", statsHandler.LeadsByIntegration)
	}

	// Portal stats dashboard
	stats := v1.Group("/portal-stats")
	{
		stats.GET("/dashboard", statsHandler.Dashboard)
		stats.GET("/leads", statsHandler.PortalLeads)
	}

	return r
}
