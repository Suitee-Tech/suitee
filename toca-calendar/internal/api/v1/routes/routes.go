package routes

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-calendar/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-calendar/internal/service"
)

func SetupRouter(cfg config.BaseConfig, appointmentService *service.AppointmentService) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := auth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{ "error": err.Error() })
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-calendar"))

	r.GET("/metrics", metrics.Handler())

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

	// Internal routes without Auth Middleware (they rely on X-Internal-Key from gateway or client)
	internalGroup := v1.Group("/calendar/internal")
	// Usamos o middleware customizado ou o padrão que já valida X-Internal-Key
	internalGroup.Use(auth.RequireInternalKey())
	{
		internalGroup.POST("/appointments", appointmentHandler.Create)
		internalGroup.GET("/deals/:id/appointments", appointmentHandler.ListByDeal)
	}

	// Apply Auth Middleware for external routes
	v1.Use(auth.InternalOrMiddleware(auth.Config{JWTSecret: cfg.JWT.Secret, SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL}), auth.RejectFunctionalRole("cliente"))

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
