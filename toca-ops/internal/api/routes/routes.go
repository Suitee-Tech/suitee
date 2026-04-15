package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/toca-ops/internal/api/handlers"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

func SetupRouter(cfg config.BaseConfig, maintenanceService *service.MaintenanceService, keyService *service.KeyService, inspectionService *service.InspectionService) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-ops"))

	r.GET("/metrics", metrics.Handler())

	// Handlers
	maintenanceHandler := handlers.NewMaintenanceHandler(maintenanceService)
	keyHandler := handlers.NewKeyHandler(keyService)
	inspectionHandler := handlers.NewInspectionHandler(inspectionService)

	// Health check
	r.Any("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-ops",
		})
	})

	// API V1
	v1 := r.Group("/api/v1")
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	internalGroup := v1.Group("/ops/internal")
	{
		internalGroup.POST("/maintenance-tickets", maintenanceHandler.Create)
		internalGroup.GET("/properties/:id/maintenance-tickets", maintenanceHandler.ListByProperty)
	}

	// Maintenance Routes
	maintenanceGroup := v1.Group("/maintenance")
	{
		maintenanceGroup.POST("", maintenanceHandler.Create)
		maintenanceGroup.GET("", maintenanceHandler.List)
		maintenanceGroup.GET("/:id", maintenanceHandler.GetByID)
		maintenanceGroup.PUT("/:id", maintenanceHandler.Update)
		maintenanceGroup.DELETE("/:id", maintenanceHandler.Delete)
		maintenanceGroup.PATCH("/:id/status", maintenanceHandler.ChangeStatus)
	}

	// Key Routes
	keysGroup := v1.Group("/keys")
	{
		keysGroup.POST("", keyHandler.Create)
		keysGroup.GET("", keyHandler.List)
		keysGroup.GET("/:id", keyHandler.GetByID)
		keysGroup.DELETE("/:id", keyHandler.Delete)
		keysGroup.POST("/:id/checkout", keyHandler.CheckOut)
		keysGroup.POST("/:id/checkin", keyHandler.CheckIn)
	}

	// Inspection Routes
	inspectionsGroup := v1.Group("/inspections")
	{
		inspectionsGroup.POST("", inspectionHandler.Create)
		inspectionsGroup.GET("", inspectionHandler.List)
		inspectionsGroup.GET("/:id", inspectionHandler.GetByID)
		inspectionsGroup.PUT("/:id", inspectionHandler.Update)
		inspectionsGroup.DELETE("/:id", inspectionHandler.Delete)
	}

	return r
}
