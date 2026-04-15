package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/toca-calendar/internal/api/handlers"
	"github.com/oginoino/toca/toca-calendar/internal/service"
)

func SetupRouter(cfg config.BaseConfig, appointmentService *service.AppointmentService) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())

	// Health check (public)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-calendar",
		})
	})

	// Dependencies
	appointmentHandler := handlers.NewAppointmentHandler(appointmentService)

	// API V1
	v1 := r.Group("/api/v1")

	// Apply Auth Middleware
	v1.Use(auth.Middleware(auth.Config{JWTSecret: cfg.JWT.Secret}))

	internalGroup := v1.Group("/calendar/internal")
	{
		internalGroup.POST("/appointments", appointmentHandler.Create)
		internalGroup.GET("/deals/:id/appointments", appointmentHandler.ListByDeal)
	}

	appointments := v1.Group("/appointments")
	{
		appointments.POST("", appointmentHandler.Create)
		appointments.GET("", appointmentHandler.List)
		appointments.GET("/:id", appointmentHandler.GetByID)
		appointments.PUT("/:id", appointmentHandler.Update)
		appointments.DELETE("/:id", appointmentHandler.Delete)
	}

	return r
}
