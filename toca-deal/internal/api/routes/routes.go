package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/storage"
	_ "github.com/oginoino/toca/toca-deal/docs"
	"github.com/oginoino/toca/toca-deal/internal/api/handlers"
	"github.com/oginoino/toca/toca-deal/internal/repository/mongodb"
	"github.com/oginoino/toca/toca-deal/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig, db *database.MongoDB, eventBus events.EventBus, storageService storage.Service) *gin.Engine {
	r := gin.New()
	r.MaxMultipartMemory = 8 << 20 // 8 MB
	r.Use(gin.Recovery())
	r.Use(gin.Logger())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-deal"})
	})

	// Serve uploaded files (static)
	r.Static("/uploads", "./uploads")

	// Dependencies
	dealRepo := mongodb.NewDealRepository(db.DB)
	propertyRepo := mongodb.NewPropertyRepository(db.Client.Database("toca_core"))
	leadRepo := mongodb.NewLeadRepository(db.Client.Database("toca_crm"))
	dealService := service.NewDealService(dealRepo, propertyRepo, leadRepo, eventBus, db.Client, storageService)
	dealHandler := handlers.NewDealHandler(dealService)

	contractRepo := mongodb.NewContractRepository(db.DB)
	contractService := service.NewContractService(contractRepo, dealRepo, eventBus)
	contractHandler := handlers.NewContractHandler(contractService)

	docRepo := mongodb.NewDocumentRepository(db.DB)
	docService := service.NewDocumentService(docRepo, storageService)
	docHandler := handlers.NewDocumentHandler(docService)

	templateRepo := mongodb.NewTemplateRepository(db.DB)
	templateService := service.NewTemplateService(templateRepo)
	templateHandler := handlers.NewTemplateHandler(templateService)

	permissionRepo := mongodb.NewPermissionRepository(db.Client)

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	// Public portal endpoints (no auth required) - now requires auth via OTP!
	portal := v1.Group("/portal")
	portal.Use(func(c *gin.Context) {
		c.Header("X-Deprecated", "true")
		c.Next()
	})
	{
		portal.GET("/:token", dealHandler.GetPortalDeal)
		portal.GET("/:token/checklist", dealHandler.GetPortalChecklist)
		portal.PATCH("/:token/checklist/:itemId/upload", dealHandler.PortalUploadChecklistItem)
	}

	// Client portal routes (authenticated via JWT)
	clientPortal := v1.Group("/client-portal")
	{
		clientPortal.GET("/channels", dealHandler.ListMyChannels)
		clientPortal.GET("/deals/:id/channel", dealHandler.GetMyDealChannel)
		clientPortal.GET("/deals", dealHandler.GetMyDeals)
		clientPortal.GET("/leads", dealHandler.GetMyLeads)
		clientPortal.GET("/deals/:id", dealHandler.GetMyDeal)
		clientPortal.GET("/deals/:id/property", dealHandler.GetMyDealProperty)
		clientPortal.GET("/deals/:id/recommendations", dealHandler.GetMyDealRecommendations)
		clientPortal.GET("/deals/:id/properties", dealHandler.SearchMyDealProperties)
		clientPortal.GET("/deals/:id/checklist", dealHandler.GetMyDealChecklist)
		clientPortal.POST("/deals/:id/checklist/:itemId/upload", dealHandler.UploadMyChecklistItem)
		clientPortal.GET("/deals/:id/checklist/:itemId/download", dealHandler.DownloadMyChecklistItem)
		clientPortal.GET("/deals/:id/appointments", dealHandler.GetMyDealAppointments)
		clientPortal.POST("/deals/:id/appointments", dealHandler.CreateMyDealAppointment)
		clientPortal.GET("/deals/:id/charges", dealHandler.GetMyDealCharges)
		clientPortal.GET("/deals/:id/maintenance", dealHandler.GetMyDealMaintenanceTickets)
		clientPortal.POST("/deals/:id/maintenance", dealHandler.CreateMyDealMaintenanceTicket)
		clientPortal.POST("/deals/:id/proposals/:proposalId/accept", dealHandler.AcceptMyDealProposal)
		clientPortal.POST("/deals/:id/proposals/:proposalId/reject", dealHandler.RejectMyDealProposal)
	}

	deals := v1.Group("/deals")
	{
		deals.POST("", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.Create)
		deals.GET("", auth.RequirePermission(permissionRepo, "deals:read"), dealHandler.List)
		deals.GET("/stats", auth.RequirePermission(permissionRepo, "deals:read"), dealHandler.GetStats)
		deals.GET("/:id", auth.RequirePermission(permissionRepo, "deals:read"), dealHandler.GetByID)
		deals.PATCH("/:id/status", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.UpdateStatus)
		deals.DELETE("/:id", auth.RequirePermission(permissionRepo, "deals:delete"), dealHandler.Delete)

		// New routes for granular Esteira Digital
		deals.POST("/:id/proposals", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.AddProposal)
		deals.PUT("/:id/due-diligence", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.UpdateDueDiligence)
		deals.POST("/:id/signers", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.AddSigner)
		deals.PATCH("/:id/signers/:signerId", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.UpdateSignerStatus)
		deals.DELETE("/:id/signers/:signerId", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.RemoveSigner)
		deals.POST("/:id/signers/:signerId/invite", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.InviteSigner)
		// Broker participation (captador, visitador, fechamento) — single source of truth
		deals.POST("/:id/broker-participations", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.AddBrokerParticipation)

		// Document checklist
		deals.PUT("/:id/checklist", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.InitChecklist)
		deals.POST("/:id/checklist", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.AddChecklistItem)
		deals.DELETE("/:id/checklist/:itemId", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.RemoveChecklistItem)
		deals.PATCH("/:id/checklist/:itemId", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.UpdateChecklistItemStatus)
		deals.POST("/:id/checklist/:itemId/solicit", auth.RequirePermission(permissionRepo, "deals:write"), dealHandler.SolicitChecklistItem)
		deals.GET("/:id/checklist/:itemId/download", auth.RequirePermission(permissionRepo, "deals:read"), dealHandler.DownloadChecklistItem)

		// Contracts within Deals context
		deals.GET("/:id/contracts", auth.RequirePermission(permissionRepo, "contracts:read"), contractHandler.ListByDeal)
	}

	contracts := v1.Group("/contracts")
	{
		contracts.POST("", auth.RequirePermission(permissionRepo, "contracts:write"), contractHandler.Create)
		contracts.GET("", auth.RequirePermission(permissionRepo, "contracts:read"), contractHandler.List)
		contracts.GET("/:id", auth.RequirePermission(permissionRepo, "contracts:read"), contractHandler.GetByID)
		contracts.PUT("/:id", auth.RequirePermission(permissionRepo, "contracts:write"), contractHandler.Update)
		contracts.DELETE("/:id", auth.RequirePermission(permissionRepo, "contracts:delete"), contractHandler.Delete)
		contracts.POST("/:id/sign", auth.RequirePermission(permissionRepo, "contracts:write"), contractHandler.Sign)
	}

	templates := v1.Group("/contract-templates")
	{
		templates.POST("", auth.RequirePermission(permissionRepo, "templates:write"), templateHandler.Create)
		templates.GET("", auth.RequirePermission(permissionRepo, "templates:read"), templateHandler.List)
		templates.GET("/:id", auth.RequirePermission(permissionRepo, "templates:read"), templateHandler.GetByID)
		templates.PUT("/:id", auth.RequirePermission(permissionRepo, "templates:write"), templateHandler.Update)
		templates.DELETE("/:id", auth.RequirePermission(permissionRepo, "templates:delete"), templateHandler.Delete)
	}

	// ── Documents: centralized single source of truth ──
	documents := v1.Group("/documents")
	{
		// CRUD
		documents.POST("", auth.RequirePermission(permissionRepo, "documents:write"), docHandler.Create)
		documents.GET("", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.List)
		documents.GET("/search", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.Search)
		documents.GET("/:id", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.GetByID)
		documents.PUT("/:id", auth.RequirePermission(permissionRepo, "documents:write"), docHandler.Update)
		documents.DELETE("/:id", auth.RequirePermission(permissionRepo, "documents:delete"), docHandler.Delete)

		// File operations
		documents.POST("/upload", auth.RequirePermission(permissionRepo, "documents:write"), docHandler.Upload)
		documents.POST("/:id/upload", auth.RequirePermission(permissionRepo, "documents:write"), docHandler.UploadToExisting)
		documents.GET("/:id/download", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.Download)
		documents.GET("/:id/download-url", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.GetDownloadURL)

		// Versioning
		documents.POST("/:id/versions", auth.RequirePermission(permissionRepo, "documents:write"), docHandler.CreateVersion)

		// Entity-scoped listing
		documents.GET("/entity/:entityType/:entityId", auth.RequirePermission(permissionRepo, "documents:read"), docHandler.ListByEntity)
	}

	return r
}
