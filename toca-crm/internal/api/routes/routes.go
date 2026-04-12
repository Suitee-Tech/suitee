package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	_ "github.com/oginoino/toca/toca-crm/docs"
	"github.com/oginoino/toca/toca-crm/internal/api/handlers"
	"github.com/oginoino/toca/toca-crm/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-crm/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig, db *database.MongoDB, eventBus events.EventBus) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-crm"})
	})

	// Dependencies
	leadRepo := mongodb.NewLeadRepository(db.DB)
	rouletteRepo := mongodb.NewRouletteRepository(db.DB)
	historyRepo := mongodb.NewRouletteHistoryRepository(db.DB)
	brokerRepo := mongodb.NewBrokerRepository(db.DB)
	leadService := service.NewLeadService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus)
	rouletteService := service.NewLeadRouletteService(leadRepo, rouletteRepo, historyRepo, brokerRepo, eventBus)
	slaService := service.NewLeadSLAService(leadRepo, rouletteRepo, eventBus)
	leadHandler := handlers.NewLeadHandler(leadService, rouletteService, slaService)
	historyHandler := handlers.NewRouletteHistoryHandler(historyRepo)

	// Roleta por evento: ao receber lead.created, atribui corretor automaticamente (round-robin).
	// Em RabbitMQ, usamos fila nomeada para ser durável e permitir múltiplas instâncias.
	if eventBus != nil {
		_ = eventBus.SubscribeWithQueue("toca-crm.lead.created.assign", "lead.created", rouletteService.HandleLeadCreatedAssign)
	}

	// Worker de SLA (redirecionamentos automáticos)
	go slaService.RunSLAWorker()

	brokerHandler := handlers.NewBrokerHandler(brokerRepo)
	permissionRepo := mongodb.NewPermissionRepository(db.Client)

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	leads := v1.Group("/leads")
	{
		leads.GET("/roulette", auth.RequirePermission(permissionRepo, "leads:configure_roulette"), leadHandler.GetRouletteConfig)
		leads.PUT("/roulette", auth.RequirePermission(permissionRepo, "leads:configure_roulette"), leadHandler.UpdateRouletteConfig)
		leads.POST("/roulette/simulate", auth.RequirePermission(permissionRepo, "leads:configure_roulette"), leadHandler.SimulateRoulette)
		leads.GET("/roulette/history", auth.RequirePermission(permissionRepo, "leads:configure_roulette"), historyHandler.ListRouletteHistory)
		leads.POST("", auth.RequirePermission(permissionRepo, "leads:write"), leadHandler.Create)
		// Everyone who is logged in should be able to read leads for communication/mentions
		leads.GET("", auth.RequirePermission(permissionRepo, ""), leadHandler.List)
		leads.PUT("/:id", auth.RequirePermission(permissionRepo, "leads:write"), leadHandler.Update)
		leads.GET("/stats", auth.RequirePermission(permissionRepo, "leads:read"), leadHandler.GetStats)
		leads.GET("/:id", auth.RequirePermission(permissionRepo, ""), leadHandler.GetByID)
		leads.POST("/:id/notes", auth.RequirePermission(permissionRepo, "leads:write"), leadHandler.AddNote)
		// Lead → Client conversion (single source of truth: same ID, new role)
		leads.POST("/:id/convert", auth.RequirePermission(permissionRepo, "leads:write"), leadHandler.ConvertToClient)
		leads.POST("/:id/invite", auth.RequirePermission(permissionRepo, "leads:write"), leadHandler.InviteClient)
	}

	// Brokers: single registration, reused across properties, leads, and deals
	brokers := v1.Group("/brokers")
	{
		brokers.POST("", auth.RequirePermission(permissionRepo, "brokers:write"), brokerHandler.Create)
		// Everyone who is logged in should be able to read brokers for communication/mentions
		brokers.GET("", auth.RequirePermission(permissionRepo, ""), brokerHandler.List)
		brokers.GET("/:id", auth.RequirePermission(permissionRepo, ""), brokerHandler.GetByID)
		brokers.GET("/:id/performance", auth.RequirePermission(permissionRepo, "brokers:read"), brokerHandler.GetPerformance)
		brokers.PUT("/:id", auth.RequirePermission(permissionRepo, "brokers:write"), brokerHandler.Update)
		brokers.DELETE("/:id", auth.RequirePermission(permissionRepo, "brokers:delete"), brokerHandler.Delete)
	}

	return r
}
