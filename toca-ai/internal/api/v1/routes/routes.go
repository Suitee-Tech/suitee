package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	pkgauth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-ai/internal/api/v1/handlers"
)

func SetupRouter(cfg config.BaseConfig, chatHandler *handlers.ChatHandler, convHandler *handlers.ConversationHandler) *gin.Engine {
	if err := pkgauth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-ai"))
	r.GET("/metrics", metrics.Handler())

	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-ai"})
	})

	v1 := r.Group("/api/v1")
	authMiddleware := pkgauth.Middleware(pkgauth.Config{SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL})
	v1.Use(authMiddleware, pkgauth.RejectFunctionalRole("cliente"))

	v1.GET("/ai/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-ai"})
	})
	v1.GET("/ai/tools", chatHandler.Tools)
	v1.POST("/ai/chat", chatHandler.Chat)

	ai := v1.Group("/ai")
	{
		ai.GET("/conversations", convHandler.List)
		ai.DELETE("/conversations/:id", convHandler.Delete)
		ai.GET("/conversations/:id/messages", convHandler.ListMessages)
	}

	return r
}
