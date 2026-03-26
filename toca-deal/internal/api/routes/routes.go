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
	dealService := service.NewDealService(dealRepo, eventBus)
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

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Public portal endpoints (no auth required)
	portal := v1.Group("/portal")
	{
		portal.GET("/:token", dealHandler.GetPortalDeal)
		portal.GET("/:token/checklist", dealHandler.GetPortalChecklist)
		portal.PATCH("/:token/checklist/:itemId/upload", dealHandler.PortalUploadChecklistItem)
	}

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	deals := v1.Group("/deals")
	{
		deals.POST("", dealHandler.Create)
		deals.GET("", dealHandler.List)
		deals.GET("/stats", dealHandler.GetStats)
		deals.GET("/:id", dealHandler.GetByID)
		deals.PATCH("/:id/status", dealHandler.UpdateStatus)
		deals.DELETE("/:id", dealHandler.Delete)

		// New routes for granular Esteira Digital
		deals.POST("/:id/proposals", dealHandler.AddProposal)
		deals.PUT("/:id/due-diligence", dealHandler.UpdateDueDiligence)
		deals.POST("/:id/signers", dealHandler.AddSigner)
		deals.PATCH("/:id/signers/:signerId", dealHandler.UpdateSignerStatus)
		// Broker participation (captador, visitador, fechamento) — single source of truth
		deals.POST("/:id/broker-participations", dealHandler.AddBrokerParticipation)

		// Document checklist
		deals.PUT("/:id/checklist", dealHandler.InitChecklist)
		deals.POST("/:id/checklist", dealHandler.AddChecklistItem)
		deals.DELETE("/:id/checklist/:itemId", dealHandler.RemoveChecklistItem)
		deals.PATCH("/:id/checklist/:itemId", dealHandler.UpdateChecklistItemStatus)
		deals.POST("/:id/checklist/:itemId/solicit", dealHandler.SolicitChecklistItem)

		// Contracts within Deals context
		deals.GET("/:id/contracts", contractHandler.ListByDeal)
	}

	contracts := v1.Group("/contracts")
	{
		contracts.POST("", contractHandler.Create)
		contracts.GET("", contractHandler.List)
		contracts.GET("/:id", contractHandler.GetByID)
		contracts.PUT("/:id", contractHandler.Update)
		contracts.DELETE("/:id", contractHandler.Delete)
		contracts.POST("/:id/sign", contractHandler.Sign)
	}

	templates := v1.Group("/contract-templates")
	{
		templates.POST("", templateHandler.Create)
		templates.GET("", templateHandler.List)
		templates.GET("/:id", templateHandler.GetByID)
		templates.PUT("/:id", templateHandler.Update)
		templates.DELETE("/:id", templateHandler.Delete)
	}

	// ── Documents: centralized single source of truth ──
	documents := v1.Group("/documents")
	{
		// CRUD
		documents.POST("", docHandler.Create)
		documents.GET("", docHandler.List)
		documents.GET("/search", docHandler.Search)
		documents.GET("/:id", docHandler.GetByID)
		documents.PUT("/:id", docHandler.Update)
		documents.DELETE("/:id", docHandler.Delete)

		// File operations
		documents.POST("/upload", docHandler.Upload)
		documents.POST("/:id/upload", docHandler.UploadToExisting)
		documents.GET("/:id/download", docHandler.Download)

		// Versioning
		documents.POST("/:id/versions", docHandler.CreateVersion)

		// Entity-scoped listing
		documents.GET("/entity/:entityType/:entityId", docHandler.ListByEntity)
	}

	return r
}
