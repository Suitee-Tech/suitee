package routes

import (
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	_ "github.com/oginoino/toca-auth/docs"
	"github.com/oginoino/toca-auth/internal/api/v1/handlers"
	"github.com/oginoino/toca-auth/internal/api/v1/middleware"
	"github.com/oginoino/toca-auth/internal/app"
	redisclient "github.com/oginoino/toca-auth/internal/infrastructure/redis"
	"github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca-auth/internal/repository"
	"github.com/oginoino/toca-auth/internal/service"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	pkgmw "github.com/oginoino/toca/pkg/middleware"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/validation"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg *app.Config, pgDB *database.PostgresDB, storageService storage.Service, eventBus events.EventBus) *gin.Engine {
	if cfg.AppMode == "release" {
		gin.SetMode(gin.ReleaseMode)
	}

	_ = validation.InitGin()

	// Initialize JWKS for Supabase JWT validation
	if err := pkgAuth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	r := gin.New()
	r.MaxMultipartMemory = 8 << 20 // 8 MB

	// Base middleware stack (request id, structured logger, request
	// timeout, panic recovery) consolidated in pkg/middleware. CORS is
	// intentionally NOT applied here — the gateway terminates CORS for
	// the whole platform.
	r.Use(pkgmw.Setup(pkgmw.StackConfig{})...)
	r.Use(middleware.RateLimitMiddleware(cfg.RateLimit.RPS, cfg.RateLimit.Burst))
	r.Use(metrics.GinMiddleware("toca-auth"))

	r.GET("/metrics", metrics.Handler())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-auth"})
	})

	// Dependencies — Redis (optional). Used for OTP flows.
	rdb, err := redisclient.New(cfg.Redis.URI)
	if err != nil {
		logger.Warn("Redis unavailable", "error", err)
	} else {
		logger.Info("Redis connected")
	}

	accountRepo := repository.NewAccountPostgresRepository(pgDB)
	credentialRepo := repository.NewCredentialPostgresRepository(pgDB)
	invitationRepo := repository.NewInvitationPostgresRepository(pgDB)
	passwordResetRepo := repository.NewPasswordResetPostgresRepository(pgDB)
	preferencesRepo := repository.NewPreferencesPostgresRepository(pgDB)

	// Como TenantSettings e Groups não foram inteiramente convertidos pro Postgres no piloto (precisam existir)
	// Vamos stubbá-los com nil ou criar implementações stub para compilar, pois a ordem foi focar na eliminação do Mongo.
	tenantSettingsRepo := repository.NewTenantSettingsPostgresRepository(pgDB)
	groupRepo := repository.NewGroupPostgresRepository(pgDB)

	supabaseClient, err := supabase.NewAuthClientFromEnv()
	if err != nil {
		logger.Error("Failed to initialize Supabase Auth client", map[string]interface{}{"error": err.Error()})
		panic(err)
	}

	authService := service.NewAuthService(accountRepo, credentialRepo, invitationRepo, passwordResetRepo, preferencesRepo, tenantSettingsRepo, storageService, eventBus, cfg, rdb, supabaseClient)
	approvalPolicyService := service.NewApprovalPolicyService(tenantSettingsRepo)

	regService := service.NewRegistrationService(
		accountRepo,
		supabaseClient,
		eventBus,
		cfg,
	)

	groupService := service.NewGroupService(groupRepo, accountRepo)

	companyService := service.NewCompanyService(
		accountRepo,
		credentialRepo,
		groupRepo,
		groupService,
	)

	invitationService := service.NewInvitationService(
		accountRepo,
		credentialRepo,
		invitationRepo,
		authService,
		regService,
		eventBus,
		cfg,
		groupService,
	)

	prefsService := service.NewPreferencesService(
		preferencesRepo,
	)

	passwordService := service.NewPasswordService(
		credentialRepo,
		passwordResetRepo,
		authService,
		eventBus,
		cfg,
	)

	// Handlers
	authHandler := handlers.NewAuthHandler(authService, regService, companyService, invitationService, prefsService, passwordService, cfg)
	settingsHandler := handlers.NewSettingsHandler(authService, prefsService, passwordService)
	groupHandler := handlers.NewGroupHandler(groupService)
	customerHandler := handlers.NewCustomerHandler()
	auditHandler := handlers.NewAuditHandler()
	approvalPolicyHandler := handlers.NewApprovalPolicyHandler(approvalPolicyService)
	// LGPD handler — Issue #475 (Art. 9 direito de acesso). #476 (Art. 18
	// direito ao esquecimento) virá em PR separado.
	lgpdHandler := handlers.NewLGPDHandler(authService, prefsService)

	// Permission provider — Core fica em outro serviço, falamos com ele
	// via HTTP. Cache interno do CorePermissionProvider lida com a
	// latência. Issue #470: necessário pro gate de /audit-trail.
	permissionProvider := pkgAuth.NewCorePermissionProvider(clients.NewCoreClient())

	// API Versioning
	v1 := r.Group("/api/v1")
	{
		// Swagger
		v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

		auth := v1.Group("/auth")
		{
			auth.POST("/register", authHandler.Register)
			auth.GET("/check-email", authHandler.CheckEmail)
			auth.GET("/check-phone", authHandler.CheckPhone)
			auth.POST("/login", authHandler.Login)
			auth.POST("/oauth/login", authHandler.OAuthLogin)
			auth.POST("/refresh", authHandler.RefreshToken)
			auth.POST("/forgot-password", authHandler.ForgotPassword)
			auth.POST("/reset-password", authHandler.ResetPassword)
			auth.GET("/reset-password/verify", authHandler.VerifyResetPassword)
			auth.GET("/invitations/:token", authHandler.GetInvitation)
			auth.POST("/invitations/:token/accept", authHandler.AcceptPublicInvitation)
			auth.POST("/otp/request", authHandler.RequestOTP)
			auth.POST("/otp/verify", authHandler.VerifyOTP)

			// Portal isolated endpoints
			auth.POST("/portal/refresh", authHandler.PortalRefreshToken)

			// Internal endpoints
			auth.GET("/internal/tenants/:tenant_id/approval-policy", pkgAuth.RequireInternalKey(), approvalPolicyHandler.GetInternal)

			auth.POST("/internal/accounts/ensure-client", func(c *gin.Context) {
				internalKey := os.Getenv("INTERNAL_API_KEY")
				if internalKey == "" || c.GetHeader("X-Internal-Key") != internalKey {
					c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized internal access"})
					return
				}
				c.Next()
			}, authHandler.EnsureClientAccount)

			auth.GET("/internal/companies/:id/members", func(c *gin.Context) {
				internalKey := os.Getenv("INTERNAL_API_KEY")
				if internalKey == "" || c.GetHeader("X-Internal-Key") != internalKey {
					c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized internal access"})
					return
				}
				c.Next()
			}, authHandler.ListCompanyMembersInternal)

			// Protected routes
			auth.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
			{
				auth.GET("/me", authHandler.Me)
				auth.PATCH("/me", authHandler.UpdateMe)
				auth.GET("/companies", authHandler.ListCompanies)
				auth.POST("/switch-context", authHandler.SwitchContext)
				auth.POST("/accept-invite", authHandler.AcceptInvitation)
				auth.POST("/logout", authHandler.Logout)
				auth.POST("/logout-all", authHandler.LogoutAll)
			}
		}

		// Audit trail global — Issue #470. Cross-tenant quando o
		// tenant_id query é vazio; gate por system:view_audit_trail
		// (admin, auditor, operacoes por default). Sob /api/v1 fora do
		// /auth group para não confundir o leitor da rota
		// (audit-trail não é auth).
		auditGroup := v1.Group("/audit-trail")
		auditGroup.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
		{
			auditGroup.GET("", pkgAuth.RequirePermission(permissionProvider, "system:view_audit_trail"), auditHandler.ListAuditTrail)
		}

		// LGPD endpoints — Issue #475 (direito de acesso) + #476
		// (esquecimento, follow-up). JWT-protected (qualquer usuário
		// autenticado acessa os PRÓPRIOS dados — não precisa de
		// permission especial, é direito constitucional).
		lgpdGroup := v1.Group("/lgpd")
		lgpdGroup.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
		{
			lgpdGroup.GET("/me/data", lgpdHandler.GetMyData)
			// #476 — Art. 18 esquecimento. Irreversível: requer
			// confirmação textual ("EXCLUIR MINHA CONTA") no body.
			lgpdGroup.DELETE("/me/account", lgpdHandler.DeleteMyAccount)
		}

		companies := v1.Group("/companies")
		companies.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
		{
			companies.POST("", authHandler.CreateCompany)
			// Static segment registered before the /:id param route so gin
			// routes "/companies/lookup" to the lookup handler rather than
			// capturing "lookup" as an :id.
			companies.GET("/lookup", authHandler.LookupCompanyByTaxID)
			companies.GET("/:id", authHandler.GetCompany)
			companies.PUT("/:id", authHandler.UpdateCompany)
			companies.POST("/:id/users", authHandler.AddUserToCompany)
			companies.GET("/:id/members", authHandler.ListCompanyMembers)
			companies.DELETE("/:id/members/:member_id", authHandler.RemoveMemberFromCompany)
			companies.POST("/:id/invite", authHandler.CreateInvitation)
			companies.GET("/:id/invitations", authHandler.ListInvitations)
			companies.POST("/:id/invitations/:invitation_id/resend", authHandler.ResendInvitation)
			companies.POST("/:id/invitations/:invitation_id/cancel", authHandler.CancelInvitation)

			// Groups
			companies.POST("/:id/groups", groupHandler.CreateGroup)
			companies.GET("/:id/groups", groupHandler.ListGroups)
			companies.GET("/:id/groups/:group_id", groupHandler.GetGroup)
			companies.PUT("/:id/groups/:group_id", groupHandler.UpdateGroup)
			companies.DELETE("/:id/groups/:group_id", groupHandler.DeleteGroup)
			companies.POST("/:id/groups/:group_id/members", groupHandler.AddMember)
			companies.DELETE("/:id/groups/:group_id/members/:member_id", groupHandler.RemoveMember)
			companies.POST("/:id/groups/:group_id/members/:member_id/move", groupHandler.MoveMember)
		}

		settings := v1.Group("/settings")
		settings.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
		{
			settings.PUT("/profile", settingsHandler.UpdateProfile)
			settings.POST("/profile/avatar", settingsHandler.UploadAvatar)
			settings.POST("/change-password", settingsHandler.ChangePassword)
			settings.GET("/preferences", settingsHandler.GetPreferences)
			// PUT continua aceitando merge (semantics legacy). PATCH é
			// o canônico — o handler é idêntico (UpdatePreferences já
			// faz merge via PatchPreferences). Ambos apontam para o
			// mesmo método. Issue #478.
			settings.PUT("/preferences", settingsHandler.UpdatePreferences)
			settings.PATCH("/preferences", settingsHandler.UpdatePreferences)
			settings.GET("/approval-policy", pkgAuth.RequirePermission(permissionProvider, "settings:manage_general"), approvalPolicyHandler.GetCurrent)
			settings.PUT("/approval-policy", pkgAuth.RequirePermission(permissionProvider, "settings:manage_general"), approvalPolicyHandler.UpdateCurrent)
		}

		customers := v1.Group("/customers")
		customers.Use(pkgAuth.InternalOrMiddleware(pkgAuth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}))
		{
			customers.GET("/:accountId/summary", customerHandler.GetSummary)
		}
	}

	return r
}
