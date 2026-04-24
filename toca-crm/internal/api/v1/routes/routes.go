package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	_ "github.com/oginoino/toca/toca-crm/docs"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-crm/internal/repository"
	"github.com/oginoino/toca/toca-crm/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig, pgDB *database.PostgresDB, eventBus events.EventBus) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-crm"))

	r.GET("/metrics", metrics.Handler())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-crm"})
	})

	// Dependencies
	leadRepo := repository.NewLeadPostgresRepository(pgDB)
	rouletteRepo := repository.NewRoulettePostgresRepository(pgDB)
	historyRepo := repository.NewRouletteHistoryPostgresRepository(pgDB)
	auditRepo := repository.NewRouletteAuditPostgresRepository(pgDB)
	brokerRepo := repository.NewBrokerPostgresRepository(pgDB)
	leadService := service.NewLeadService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus, pgDB)
	rouletteService := service.NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus, auditRepo)
	slaService := service.NewLeadSLAService(leadRepo, rouletteRepo, brokerRepo, eventBus, auditRepo)
	leadHandler := handlers.NewLeadHandler(leadService, rouletteService, slaService)
	historyHandler := handlers.NewRouletteHistoryHandler(historyRepo)
	auditHandler := handlers.NewRouletteAuditHandler(auditRepo)
	customerHandler := handlers.NewCustomerHandler(leadRepo)

	// Roleta por evento: ao receber lead.created, atribui corretor automaticamente (round-robin).
	// Em RabbitMQ, usamos fila nomeada para ser durável e permitir múltiplas instâncias.
	if eventBus != nil {
		_ = eventBus.SubscribeWithQueue("toca-crm.lead.created.assign", "lead.created", rouletteService.HandleLeadCreatedAssign)
		_ = eventBus.SubscribeWithQueue("toca-crm.deal.contract.signed.convert", "deal.contract.signed", leadService.HandleDealContractSignedConvert)
	}

	// Worker de SLA (redirecionamentos automáticos)
	go slaService.RunSLAWorker()

	brokerHandler := handlers.NewBrokerHandler(brokerRepo)
	permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Apply Auth Middleware
	v1.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

	leads := v1.Group("/leads")
	{
		leads.GET("/roulette", auth.RequireAnyPermission(permissionProvider, "leads:view_roulette", "leads:configure_roulette"), leadHandler.GetRouletteConfig)
		leads.GET("/roulette/unassigned", auth.RequireAnyPermission(permissionProvider, "leads:view_roulette", "leads:configure_roulette"), leadHandler.GetRouletteUnassignedStatus)
		leads.PUT("/roulette", auth.RequirePermission(permissionProvider, "leads:configure_roulette"), leadHandler.UpdateRouletteConfig)
		leads.POST("/roulette/simulate", auth.RequirePermission(permissionProvider, "leads:configure_roulette"), leadHandler.SimulateRoulette)
		leads.GET("/roulette/history", auth.RequireAnyPermission(permissionProvider, "leads:view_roulette", "leads:configure_roulette"), historyHandler.ListRouletteHistory)
		leads.GET("/roulette/audit", auth.RequirePermission(permissionProvider, "system:view_audit_trail"), auditHandler.ListRouletteAudit)
		leads.POST("", auth.RequirePermission(permissionProvider, "leads:write"), leadHandler.Create)
		// Everyone who is logged in should be able to read leads for communication/mentions
		leads.GET("", auth.RequirePermission(permissionProvider, ""), leadHandler.List)
		leads.PUT("/:id", auth.RequirePermission(permissionProvider, "leads:write"), leadHandler.Update)
		leads.GET("/stats", auth.RequirePermission(permissionProvider, "leads:read"), leadHandler.GetStats)
		leads.GET("/:id", auth.RequirePermission(permissionProvider, ""), leadHandler.GetByID)
		leads.POST("/:id/notes", auth.RequirePermission(permissionProvider, "leads:write"), leadHandler.AddNote)
		// Lead → Client conversion (single source of truth: same ID, new role)
		leads.POST("/:id/convert", auth.RequirePermission(permissionProvider, "leads:write"), leadHandler.ConvertToClient)
		leads.POST("/:id/invite", auth.RequirePermission(permissionProvider, "leads:write"), leadHandler.InviteClient)
	}

	// Brokers: single registration, reused across properties, leads, and deals
	brokers := v1.Group("/brokers")
	{
		brokers.POST("", auth.RequirePermission(permissionProvider, "brokers:write"), brokerHandler.Create)
		// Everyone who is logged in should be able to read brokers for communication/mentions
		brokers.GET("", auth.RequirePermission(permissionProvider, ""), brokerHandler.List)
		brokers.GET("/:id", auth.RequirePermission(permissionProvider, ""), brokerHandler.GetByID)
		brokers.GET("/:id/performance", auth.RequirePermission(permissionProvider, "brokers:read"), brokerHandler.GetPerformance)
		brokers.PUT("/:id", auth.RequirePermission(permissionProvider, "brokers:write"), brokerHandler.Update)
		brokers.DELETE("/:id", auth.RequirePermission(permissionProvider, "brokers:delete"), brokerHandler.Delete)
	}

	customers := v1.Group("/customers")
	{
		customers.GET("/:id", auth.RequirePermission(permissionProvider, "customers:read"), customerHandler.GetProfile)
		customers.GET("/:id/summary", auth.RequirePermission(permissionProvider, "customers:read"), customerHandler.GetSummary)
		customers.GET("/:id/leads", auth.RequirePermission(permissionProvider, "customers:read"), customerHandler.ListLeads)
		customers.GET("/:id/deals", auth.RequirePermission(permissionProvider, "customers:read"), auth.RequirePermission(permissionProvider, "deals:read"), customerHandler.ListDeals)
		customers.GET("/:id/charges", auth.RequirePermission(permissionProvider, "customers:read"), auth.RequirePermission(permissionProvider, "charges:read"), customerHandler.ListCharges)
		customers.GET("/:id/appointments", auth.RequirePermission(permissionProvider, "customers:read"), auth.RequirePermission(permissionProvider, "leads:read"), customerHandler.ListAppointments)
		customers.GET("/:id/tickets", auth.RequirePermission(permissionProvider, "customers:read"), auth.RequirePermission(permissionProvider, "tickets:read"), customerHandler.ListTickets)
	}

	return r
}
