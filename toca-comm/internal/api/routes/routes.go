package routes

import (
	"github.com/gin-gonic/gin"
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

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Internal API (could be protected by API Key instead of User Token)
	// For simplicity, we assume internal network security or shared secret middleware
	notifications := v1.Group("/notifications")
	{
		notifications.POST("/send", notifHandler.Send)
	}

	return r
}
