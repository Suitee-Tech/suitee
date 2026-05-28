package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-ops/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-ops/internal/services"
)

func SetupRouter(cfg config.BaseConfig, maintenanceService *services.MaintenanceService, keyService *services.KeyService, inspectionService *services.InspectionService, ticketService *services.TicketService) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-ops"))

	r.GET("/metrics", metrics.Handler())

	// Handlers
	maintenanceHandler := handlers.NewMaintenanceHandler(maintenanceService)
	keyHandler := handlers.NewKeyHandler(keyService)
	inspectionHandler := handlers.NewInspectionHandler(inspectionService)
	ticketHandler := handlers.NewTicketHandler(ticketService)
	permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())

	// Health check
	r.Any("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-ops",
		})
	})

	// API V1
	v1 := r.Group("/api/v1")

	internalGroup := v1.Group("/ops/internal")
	internalGroup.Use(auth.RequireInternalKey())
	{
		internalGroup.POST("/maintenance-tickets", maintenanceHandler.Create)
		internalGroup.GET("/properties/:id/maintenance-tickets", maintenanceHandler.ListByProperty)
		internalGroup.POST("/tickets", ticketHandler.Create)
		internalGroup.GET("/tickets/by-requester/:accountID", ticketHandler.ListByRequester)
		internalGroup.POST("/tickets/:id/comments", ticketHandler.AddComment)
		internalGroup.GET("/tickets/:id", ticketHandler.GetByIDInternal)
		// Used by toca-deal contract termination to verify whether an
		// exit inspection has been completed for the contract.
		internalGroup.GET("/inspections", inspectionHandler.ListByContractInternal)
	}

	secured := v1.Group("")
	secured.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

	// Maintenance Routes
	maintenanceGroup := secured.Group("/maintenance")
	{
		maintenanceGroup.POST("", maintenanceHandler.Create)
		maintenanceGroup.GET("", maintenanceHandler.List)
		maintenanceGroup.GET("/:id", maintenanceHandler.GetByID)
		maintenanceGroup.PUT("/:id", maintenanceHandler.Update)
		maintenanceGroup.DELETE("/:id", maintenanceHandler.Delete)
		maintenanceGroup.PATCH("/:id/status", maintenanceHandler.ChangeStatus)
	}

	// Key Routes
	keysGroup := secured.Group("/keys")
	{
		keysGroup.POST("", keyHandler.Create)
		keysGroup.GET("", keyHandler.List)
		keysGroup.GET("/:id", keyHandler.GetByID)
		keysGroup.DELETE("/:id", keyHandler.Delete)
		keysGroup.POST("/:id/checkout", keyHandler.CheckOut)
		keysGroup.POST("/:id/checkin", keyHandler.CheckIn)
	}

	// Inspection Routes
	inspectionsGroup := secured.Group("/inspections")
	{
		inspectionsGroup.POST("", inspectionHandler.Create)
		inspectionsGroup.GET("", inspectionHandler.List)
		inspectionsGroup.GET("/:id", inspectionHandler.GetByID)
		inspectionsGroup.PUT("/:id", inspectionHandler.Update)
		inspectionsGroup.DELETE("/:id", inspectionHandler.Delete)
		// FASE 4 (integração total) — record EXIT inspection deductions.
		// Each line becomes a Charge in toca-financial via the
		// inspection.deductions_recorded event.
		inspectionsGroup.POST("/:id/deductions", inspectionHandler.RecordDeductions)
		// Issue #440 — upload de fotos por finding (item do checklist
		// da vistoria). Multipart, até 5 fotos por request, server faz
		// resize 1920px + JPEG q=85 antes de mandar pro storage.
		inspectionsGroup.POST("/:id/findings/:finding_id/photos", inspectionHandler.UploadFindingPhotos)
		// Issue #435 — gera o PDF do laudo a partir das findings,
		// sobe pro storage e grava ReportURL na inspeção.
		inspectionsGroup.POST("/:id/generate-laudo", inspectionHandler.GenerateLaudo)
		// Issue #432 — template do checklist por tenant. Frontend
		// consome no mount do InspectionChecklistDialog; quando o
		// tenant não tem override cadastrado, devolve o template
		// default residencial. Rota leve, sem permission gating além
		// de tenant context.
		inspectionsGroup.GET("/template", inspectionHandler.GetTemplate)
	}

	// Tickets Routes
	ticketsGroup := secured.Group("/tickets")
	{
		ticketsGroup.POST("", auth.RequirePermission(permissionProvider, "tickets:write"), ticketHandler.Create)
		ticketsGroup.GET("", auth.RequirePermission(permissionProvider, "tickets:read"), ticketHandler.List)
		ticketsGroup.GET("/:id", auth.RequirePermission(permissionProvider, "tickets:read"), ticketHandler.GetByID)
		ticketsGroup.PATCH("/:id/status", auth.RequirePermission(permissionProvider, "tickets:write"), ticketHandler.UpdateStatus)
		ticketsGroup.PATCH("/:id/assign", auth.RequirePermission(permissionProvider, "tickets:write"), ticketHandler.Assign)
		ticketsGroup.POST("/:id/comments", auth.RequirePermission(permissionProvider, "tickets:write"), ticketHandler.AddComment)
	}

	return r
}
