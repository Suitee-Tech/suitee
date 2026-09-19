package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-ops/internal/services"
)

func SetupRouter(cfg config.BaseConfig, maintenanceService *services.MaintenanceService, keyService *services.KeyService, inspectionService *services.InspectionService, ticketService *services.TicketService, supplierService *services.SupplierService) *gin.Engine {
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-ops"))

	r.GET("/metrics", metrics.Handler())

	maintenanceHandler := NewMaintenanceHandler(maintenanceService)
	keyHandler := NewKeyHandler(keyService)
	supplierHandler := NewSupplierHandler(supplierService)
	inspectionHandler := NewInspectionHandler(inspectionService)
	ticketHandler := NewTicketHandler(ticketService)
	permissionProvider := auth.NewCorePermissionProvider(clients.NewCoreClient())

	r.Any("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-ops",
		})
	})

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
		internalGroup.GET("/inspections", inspectionHandler.ListByContractInternal)
	}

	secured := v1.Group("")
	secured.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

	maintenanceGroup := secured.Group("/maintenance")
	{
		maintenanceGroup.POST("", maintenanceHandler.Create)
		maintenanceGroup.GET("", maintenanceHandler.List)
		maintenanceGroup.GET("/:id", maintenanceHandler.GetByID)
		maintenanceGroup.PUT("/:id", maintenanceHandler.Update)
		maintenanceGroup.DELETE("/:id", maintenanceHandler.Delete)
		maintenanceGroup.PATCH("/:id/status", maintenanceHandler.ChangeStatus)
	}

	keysGroup := secured.Group("/keys")
	{
		keysGroup.POST("", keyHandler.Create)
		keysGroup.GET("", keyHandler.List)
		keysGroup.GET("/:id", keyHandler.GetByID)
		keysGroup.DELETE("/:id", keyHandler.Delete)
		keysGroup.POST("/:id/checkout", keyHandler.CheckOut)
		keysGroup.POST("/:id/checkin", keyHandler.CheckIn)
	}

	// Cadastro de profissionais/fornecedores: reutilizado por manutenção e
	// vistoria para acionar sempre o mesmo prestador.
	suppliersGroup := secured.Group("/suppliers")
	{
		suppliersGroup.POST("", supplierHandler.Create)
		suppliersGroup.GET("", supplierHandler.List)
		suppliersGroup.GET("/service-types", supplierHandler.ServiceTypes)
		suppliersGroup.GET("/:id", supplierHandler.GetByID)
		suppliersGroup.PUT("/:id", supplierHandler.Update)
		suppliersGroup.DELETE("/:id", supplierHandler.Delete)
	}

	inspectionsGroup := secured.Group("/inspections")
	{
		inspectionsGroup.POST("", inspectionHandler.Create)
		inspectionsGroup.GET("", inspectionHandler.List)
		inspectionsGroup.GET("/:id", inspectionHandler.GetByID)
		inspectionsGroup.PUT("/:id", inspectionHandler.Update)
		inspectionsGroup.DELETE("/:id", inspectionHandler.Delete)
		inspectionsGroup.POST("/:id/deductions", inspectionHandler.RecordDeductions)
		inspectionsGroup.POST("/:id/findings/:finding_id/photos", inspectionHandler.UploadFindingPhotos)
		inspectionsGroup.POST("/:id/generate-laudo", inspectionHandler.GenerateLaudo)
		inspectionsGroup.GET("/template", inspectionHandler.GetTemplate)
	}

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
