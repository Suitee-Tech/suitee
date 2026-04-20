package routes

import (
	"github.com/gin-gonic/gin"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca-core/internal/api/v1/middleware"
	"github.com/oginoino/toca-core/internal/api/v1/handlers"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/service"

	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
	_ "github.com/oginoino/toca-core/docs"
)

func SetupRouter(
	cfg *app.Config,
	propertyService service.PropertyService,
	partnershipService *service.PartnershipService,
	settingsService *service.SettingsService,
	storageSvc storage.Service,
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

	// Middlewares
	r.Use(middleware.Logger())
	r.Use(middleware.Recovery())
	// r.Use(middleware.SetupCORS(cfg.CORS)) // Disable CORS on service level to avoid double CORS with Gateway
	r.Use(middleware.RateLimitMiddleware(cfg.RateLimit.RPS, cfg.RateLimit.Burst))
	r.Use(metrics.GinMiddleware("toca-core"))
	
	// Authentication Middleware
	// Applied globally but skips public endpoints via whitelist check inside the middleware
	// Alternatively, we can apply it to specific groups. Here we apply globally for simplicity and security by default.
	r.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{JWTSecret: cfg.JWT.Secret, SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), pkgAuth.RejectFunctionalRole("cliente"))

	// Dependencies
	propertyHandler := handlers.NewPropertyHandler(propertyService, storageSvc)
	partnershipHandler := handlers.NewPartnershipHandler(partnershipService)
	healthHandler := handlers.NewHealthHandler()
	settingsHandler := handlers.NewSettingsHandler(settingsService)
	permissionsHandler := handlers.NewPermissionsHandler(settingsService)
	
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
			// Exemplo de aplicação do middleware ABAC (RequirePermission)
			properties.POST("", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.Create)
			properties.GET("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:read"), propertyHandler.GetByID)
			properties.GET("", pkgAuth.RequirePermission(permissionAdapter, "properties:read"), propertyHandler.GetAll)
			properties.PUT("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.Update)
			properties.DELETE("/:id", pkgAuth.RequirePermission(permissionAdapter, "properties:delete"), propertyHandler.Delete)
			properties.POST("/:id/media/images", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.UploadImage)
			properties.DELETE("/:id/media/images", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.DeleteImage)

			// Cross-entity linking — single source of truth
			properties.POST("/:id/interested-leads", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.AddInterestedLead)
			properties.DELETE("/:id/interested-leads/:leadId", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.RemoveInterestedLead)
			properties.POST("/:id/capturing-brokers", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.AddCapturingBroker)
			properties.POST("/:id/owners", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.AddOwner)
			properties.PATCH("/:id/active-deal", pkgAuth.RequirePermission(permissionAdapter, "properties:write"), propertyHandler.SetActiveDeal)
		}

		partnerships := v1.Group("/partnerships")
		{
			partnerships.POST("", pkgAuth.RequirePermission(permissionAdapter, "company:manage_members"), partnershipHandler.Create)
			partnerships.GET("", partnershipHandler.List)
			partnerships.GET("/:id", partnershipHandler.GetByID)
			partnerships.PUT("/:id/financial-config", pkgAuth.RequirePermission(permissionAdapter, "company:manage_members"), partnershipHandler.UpdateFinancialConfig)
			partnerships.PUT("/:id/permissions", pkgAuth.RequirePermission(permissionAdapter, "company:manage_members"), partnershipHandler.UpdatePermissions)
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
