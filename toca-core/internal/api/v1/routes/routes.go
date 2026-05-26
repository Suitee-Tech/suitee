package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/api/v1/handlers"
	"github.com/oginoino/toca-core/internal/api/v1/middleware"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/service"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/validation"

	_ "github.com/oginoino/toca-core/docs"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(
	cfg *app.Config,
	propertyService service.PropertyService,
	partnershipService *service.PartnershipService,
	settingsService *service.SettingsService,
	storageSvc storage.Service,
	// eventBus is used by the captação aggregator handler to emit
	// `property.captured`. Pass nil when RabbitMQ is not wired (the handler
	// degrades gracefully — the property is still persisted).
	eventBus events.EventBus,
) *gin.Engine {
	if cfg.AppMode == "release" {
		gin.SetMode(gin.ReleaseMode)
	}

	_ = validation.InitGin()

	// Initialize JWKS for Supabase JWT validation
	if err := pkgAuth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	r := gin.New()
	r.MaxMultipartMemory = 12 << 20 // 12 MB

	// Base middleware stack (request id, structured logger, request
	// timeout, panic recovery) consolidated in pkg/middleware. CORS is
	// intentionally NOT applied here — the gateway terminates CORS for
	// the whole platform.
	r.Use(pkgmw.Setup(pkgmw.StackConfig{})...)
	r.Use(middleware.RateLimitMiddleware(cfg.RateLimit.RPS, cfg.RateLimit.Burst))
	r.Use(metrics.GinMiddleware("toca-core"))

	// Authentication Middleware
	// Applied globally but skips public endpoints via whitelist check inside the middleware
	// Alternatively, we can apply it to specific groups. Here we apply globally for simplicity and security by default.
	r.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), pkgAuth.RejectFunctionalRole("cliente"))

	// Dependencies
	propertyHandler := handlers.NewPropertyHandler(propertyService, storageSvc, eventBus)
	partnershipHandler := handlers.NewPartnershipHandler(partnershipService)
	healthHandler := handlers.NewHealthHandler()
	settingsHandler := handlers.NewSettingsHandler(settingsService)
	permissionsHandler := handlers.NewPermissionsHandler(settingsService)
	captacaoHandler := handlers.NewCaptacaoHandler(propertyService, eventBus)

	permissionAdapter := middleware.NewPermissionAdapter(settingsService)

	// API Versioning
	// Health check (no auth)
	r.Any("/health", healthHandler.HealthCheck)
	r.GET("/metrics", metrics.Handler())

	v1 := r.Group("/api/v1")
	{
		// Swagger
		v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

		// Health check (compatibilidade com Gateway: /api/v1/health)
		v1.Any("/health", healthHandler.HealthCheck)

		// This route must have auth middleware explicitly, or be inside a group with auth middleware if it relies on JWT context
		v1.GET("/me/permissions", pkgAuth.RequirePermission(permissionAdapter, ""), permissionsHandler.GetMyPermissions)

		properties := v1.Group("/properties")
		{
			// `Create` registers a brand-new property in the portfolio — that's
			// the captação act, so it requires `properties:capture`. Existing
			// edits (Update/UploadImage/etc.) keep `properties:write`. Adding
			// owners and capturing brokers to an already-created property are
			// also part of the captação flow and so are gated by the same
			// permission. See plan Phase 1 item 4.
			properties.POST("", pkgAuth.RequirePermission(permissionAdapter, "properties:capture"), propertyHandler.Create)
			properties.GET("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:read"), propertyHandler.GetByID)
			properties.GET("", pkgAuth.RequirePermission(permissionAdapter, "properties:read"), propertyHandler.GetAll)
			properties.PUT("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.Update)
			properties.DELETE("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:delete"), propertyHandler.Delete)
			properties.POST("/:id/media/images", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.UploadImage)
			properties.DELETE("/:id/media/images", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.DeleteImage)

			// Cross-entity linking — single source of truth
			properties.POST("/:id/interested-leads", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.AddInterestedLead)
			properties.DELETE("/:id/interested-leads/:leadId", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.RemoveInterestedLead)
			properties.POST("/:id/capturing-brokers", pkgAuth.RequirePermission(permissionAdapter, "properties:capture"), propertyHandler.AddCapturingBroker)
			properties.POST("/:id/owners", pkgAuth.RequirePermission(permissionAdapter, "properties:capture"), propertyHandler.AddOwner)
			properties.PATCH("/:id/active-deal", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.SetActiveDeal)
		}

		// Captação aggregator endpoint — Phase 3.4. Single POST creates the
		// Property, attaches owner-leads and capturing brokers, and publishes
		// `property.captured`. Same `properties:capture` permission as the
		// individual sub-endpoints (no extra permission needed).
		captacao := v1.Group("/captacao")
		{
			captacao.POST("", pkgAuth.RequirePermission(permissionAdapter, "properties:capture"), captacaoHandler.Capturar)
		}

		partnerships := v1.Group("/partnerships")
		{
			// Writes gate on `partnerships:write` (admin/gestor); reads gate
			// on `partnerships:read`. Migrated off `company:manage_members`
			// so partnership management is no longer coupled to blanket
			// company administration.
			partnerships.POST("", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.Create)
			partnerships.GET("", pkgAuth.RequirePermission(permissionAdapter, "partnerships:read"), partnershipHandler.List)
			// Aggregated shared properties across every active partnership the
			// caller participates in. STATIC path — registered BEFORE the
			// `/:id` param routes so gin does not capture "shared" as an :id.
			partnerships.GET("/shared/properties", pkgAuth.RequirePermission(permissionAdapter, "shared_content:read"), partnershipHandler.AllSharedProperties)
			partnerships.GET("/:id", pkgAuth.RequirePermission(permissionAdapter, "partnerships:read"), partnershipHandler.GetByID)
			partnerships.POST("/:id/accept", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.Accept)
			partnerships.POST("/:id/reject", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.Reject)
			partnerships.PUT("/:id/financial-config", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.UpdateFinancialConfig)
			partnerships.PUT("/:id/permissions", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.UpdatePermissions)
			partnerships.PUT("/:id/sharing-config", pkgAuth.RequirePermission(permissionAdapter, "partnerships:write"), partnershipHandler.UpdateSharingConfig)
			// Shared portfolio — returns the counterpart company's shared
			// properties. No extra permission middleware: the service
			// enforces the partnership-level shared_portfolio permission and
			// verifies the caller participates in the partnership.
			partnerships.GET("/:id/shared-portfolio", partnershipHandler.SharedPortfolio)
		}

		companySettings := v1.Group("/company-settings")
		{
			companySettings.GET("", settingsHandler.GetCompanySettings)
			companySettings.PUT("", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_general"), settingsHandler.UpdateCompanySettings)
			companySettings.POST("/logo", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_appearance"), settingsHandler.UploadLogo)

			companySettings.GET("/appearance", settingsHandler.GetAppearance)
			companySettings.PUT("/appearance", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_appearance"), settingsHandler.UpdateAppearance)

			companySettings.GET("/permissions", settingsHandler.GetPermissions)
			companySettings.PUT("/permissions", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_permissions"), settingsHandler.UpdatePermissions)

			companySettings.GET("/notifications", settingsHandler.GetNotifications)
			companySettings.PUT("/notifications", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_notifications"), settingsHandler.UpdateNotifications)

			companySettings.POST("/webhooks", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"), settingsHandler.CreateWebhook)
			companySettings.GET("/webhooks", settingsHandler.ListWebhooks)
			companySettings.PUT("/webhooks/:id", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"), settingsHandler.UpdateWebhook)
			companySettings.DELETE("/webhooks/:id", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"), settingsHandler.DeleteWebhook)

			companySettings.POST("/api-keys", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"), settingsHandler.CreateAPIKey)
			companySettings.GET("/api-keys", settingsHandler.ListAPIKeys)
			companySettings.DELETE("/api-keys/:id", pkgAuth.RequirePermission(permissionAdapter, "settings:manage_integrations"), settingsHandler.RevokeAPIKey)
		}
	}

	return r
}
