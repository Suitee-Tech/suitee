package routes

import (
	"github.com/gin-gonic/gin"
	pkgauth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	_ "github.com/oginoino/toca/toca-comm/docs"
	"github.com/oginoino/toca/toca-comm/internal/api/handlers"
	"github.com/oginoino/toca/toca-comm/internal/service"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())

	// Dependencies
	notifService := service.NewNotificationService()
	notifHandler := handlers.NewNotificationHandler(notifService)

	msgService := service.NewMessageService()
	msgHandler := handlers.NewMessageHandler(msgService)

	// Auth middleware (shared across services)
	authMiddleware := pkgauth.Middleware(pkgauth.Config{
		JWTSecret: cfg.JWT.Secret,
	})

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Internal/unprotected notifications (called by other microservices, network-level security)
	notifications := v1.Group("/notifications")
	{
		notifications.POST("/send", notifHandler.Send)
	}

	// Authenticated messaging endpoints
	channels := v1.Group("/channels", authMiddleware)
	{
		channels.POST("", msgHandler.CreateChannel)
		channels.GET("", msgHandler.ListChannels)
		channels.GET("/:id", msgHandler.GetChannel)
		channels.POST("/:id/messages", msgHandler.SendMessage)
		channels.GET("/:id/messages", msgHandler.GetMessages)
		channels.POST("/:id/read", msgHandler.MarkRead)
		channels.POST("/:id/participants", msgHandler.AddParticipant)
		channels.DELETE("/:id/participants/:participantId", msgHandler.RemoveParticipant)
		channels.PATCH("/:id/status", msgHandler.UpdateStatus)
	}

	return r
}
