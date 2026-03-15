package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-calendar/internal/api/handlers"
	"github.com/oginoino/toca/toca-calendar/internal/repository/mongodb"
)

func SetupRouter(cfg config.BaseConfig, db *database.MongoDB) *gin.Engine {
	r := gin.Default()

	// Repositories
	appointmentRepo := mongodb.NewAppointmentRepository(db)

	// Handlers
	appointmentHandler := handlers.NewAppointmentHandler(appointmentRepo)

	r.GET("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-calendar",
		})
	})

	// Calendar Routes
	v1 := r.Group("/api/v1")
	{
		appointments := v1.Group("/appointments")
		{
			appointments.POST("", appointmentHandler.Create)
			appointments.GET("", appointmentHandler.GetAll)
			appointments.GET("/:id", appointmentHandler.GetByID)
			appointments.PUT("/:id", appointmentHandler.Update)
			appointments.DELETE("/:id", appointmentHandler.Delete)
		}
	}

	return r
}
