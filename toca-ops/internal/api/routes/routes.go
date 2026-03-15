package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-ops/internal/api/handlers"
	"github.com/oginoino/toca/toca-ops/internal/repository/mongodb"
)

func SetupRouter(cfg config.BaseConfig, db *database.MongoDB) *gin.Engine {
	r := gin.Default()

	// Repositories
	maintenanceRepo := mongodb.NewMaintenanceRepository(db)

	// Handlers
	maintenanceHandler := handlers.NewMaintenanceHandler(maintenanceRepo)

	r.GET("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-ops",
		})
	})

	// Maintenance Routes
	// Assuming Gateway strips /api/v1/maintenance prefix?
	// The gateway uses reverseProxy(opsServiceURL), which forwards the FULL path unless rewritten.
	// Gin reverse proxy usually keeps the path.
	// So if gateway receives /api/v1/maintenance, it forwards /api/v1/maintenance to toca-ops.
	// BUT, usually we want microservices to serve on root or specific path.
	// Let's assume the gateway passes the path as is.

	// If the gateway config is just `reverseProxy(opsServiceURL)`, it passes `/api/v1/maintenance`.
	// So I should group under `/api/v1/maintenance` OR handle rewriting in gateway.
	// Given the gateway code, it doesn't seem to rewrite.
	// So I will match the path here.

	v1 := r.Group("/api/v1")
	{
		maintenance := v1.Group("/maintenance")
		{
			maintenance.POST("", maintenanceHandler.Create)
			maintenance.GET("", maintenanceHandler.GetAll)
			// Add GET /:id, PUT /:id, DELETE /:id later
		}
	}

	return r
}
