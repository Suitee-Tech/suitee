package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-calendar/internal/services"
)

func SetupRouter(cfg config.BaseConfig, appointmentService *services.AppointmentService) *gin.Engine {
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-calendar"))

	r.GET("/metrics", metrics.Handler())

	r.Any("/health", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"status":  "ok",
			"service": "toca-calendar",
		})
	})

	appointmentHandler := NewAppointmentHandler(appointmentService)

	v1 := r.Group("/api/v1")

	internalGroup := v1.Group("/calendar/internal")
	internalGroup.Use(auth.RequireInternalKey())
	{
		internalGroup.POST("/appointments", appointmentHandler.InternalCreate)
		internalGroup.GET("/appointments/:id", appointmentHandler.InternalGetByID)
		internalGroup.PUT("/appointments/:id", appointmentHandler.InternalUpdate)
		internalGroup.DELETE("/appointments/:id", appointmentHandler.InternalDelete)
		internalGroup.GET("/deals/:id/appointments", appointmentHandler.ListByDeal)
	}

	v1.Use(auth.InternalOrMiddleware(auth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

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
