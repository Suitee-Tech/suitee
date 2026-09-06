package routes

import (
	"net/http"

	"github.com/gin-gonic/gin"
	pkgauth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/pkg/validation"
	_ "github.com/oginoino/toca/toca-comm/docs"
	"github.com/oginoino/toca/toca-comm/internal/api/v1/handlers"
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

func SetupRouter(cfg config.BaseConfig, msgHandler *handlers.MessageHandler, notifHandler *handlers.NotificationHandler, inappNotifHandler *handlers.InAppNotificationHandler, wsHandler *handlers.WebSocketHandler) *gin.Engine {
	// Initialize JWKS for Supabase JWT validation
	if err := pkgauth.InitJWKS(cfg.JWT.SupabaseJWKSURL); err != nil {
		logger.Error("Failed to initialize JWKS", map[string]interface{}{"error": err.Error()})
	}

	_ = validation.InitGin()

	r := gin.New()
	r.MaxMultipartMemory = 8 << 20 // 8 MB
	r.Use(gin.Recovery())
	r.Use(gin.Logger())
	r.Use(metrics.GinMiddleware("toca-comm"))

	r.GET("/metrics", metrics.Handler())

	// Health check (no auth)
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "toca-comm"})
	})

	// Auth middleware (shared across services)
	authMiddleware := pkgauth.InternalOrMiddleware(pkgauth.Config{
		SupabaseJWKSURL: cfg.JWT.SupabaseJWKSURL,
	})

	// API V1
	v1 := r.Group("/api/v1")

	// Swagger
	v1.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// WhatsApp webhook — Issue #443 follow-up. NÃO usa JWT (Meta envia
	// sem auth header) — protegido por signature HMAC-SHA256 com
	// app_secret e por token compartilhado no GET verify. Sob /api/v1
	// para herdar o request_id middleware mas fora de authMiddleware.
	whatsappWebhook := handlers.NewWhatsAppWebhookHandler()
	v1.GET("/webhooks/whatsapp", whatsappWebhook.Verify)
	v1.POST("/webhooks/whatsapp", whatsappWebhook.Receive)

	// SMS webhook (Zenvia) — Issue #444. Mesma postura do WhatsApp:
	// sem JWT, protegido por HMAC-SHA1 com SMS_ZENVIA_WEBHOOK_SECRET.
	// Zenvia não faz verification handshake — só POST de delivery
	// status. Mesma motivação de ficar sob /api/v1 (request_id).
	smsWebhook := handlers.NewSMSWebhookHandler()
	v1.POST("/webhooks/sms", smsWebhook.Receive)

	// Internal/unprotected notifications (called by other microservices, network-level security)
	notifications := v1.Group("/notifications")
	notifications.Use(pkgauth.RequireInternalKey())
	{
		notifications.POST("/send", notifHandler.Send)
	}

	internalComm := v1.Group("/comm/internal")
	internalComm.Use(pkgauth.RequireInternalKey())
	{
		internalComm.POST("/channels/ensure", msgHandler.EnsureChannelForDeal)
		internalComm.POST("/channels/direct", msgHandler.EnsureDirectChannel)
		internalComm.GET("/channels", msgHandler.ListChannelsByParticipant)
		internalComm.POST("/notifications/:accountId", inappNotifHandler.PushNotification)
	}

	// In-app notifications
	inappNotifs := v1.Group("/notifications/inapp", authMiddleware)
	{
		inappNotifs.GET("", inappNotifHandler.List)
		inappNotifs.GET("/unread-count", inappNotifHandler.GetUnreadCount)
		inappNotifs.PUT("/read-all", inappNotifHandler.MarkAllAsRead)
		inappNotifs.PUT("/:id/read", inappNotifHandler.MarkAsRead)
	}

	// WebSocket endpoint
	v1.GET("/ws", authMiddleware, wsHandler.ServeWS)

	// Autocomplete endpoint
	v1.GET("/autocomplete", authMiddleware, msgHandler.Autocomplete)

	// Authenticated messaging endpoints
	v1.GET("/messages/search", authMiddleware, msgHandler.SearchMessages)

	channels := v1.Group("/channels", authMiddleware)
	{
		channels.POST("", msgHandler.CreateChannel)
		channels.GET("", msgHandler.ListChannels)
		channels.GET("/:id", msgHandler.GetChannel)
		channels.PATCH("/:id", msgHandler.UpdateChannel)
		channels.POST("/:id/messages", msgHandler.SendMessage)
		channels.POST("/:id/messages/upload", msgHandler.UploadAttachment)
		channels.GET("/:id/messages/attachments/:attachmentId/download", msgHandler.DownloadAttachment)
		channels.GET("/:id/messages", msgHandler.GetMessages)
		channels.PATCH("/:id/messages/:messageId", msgHandler.EditMessage)
		channels.DELETE("/:id/messages/:messageId", msgHandler.DeleteMessage)
		channels.POST("/:id/messages/:messageId/reactions", msgHandler.AddReaction)
		channels.DELETE("/:id/messages/:messageId/reactions/:emoji", msgHandler.RemoveReaction)
		channels.PATCH("/:id/messages/:messageId/pin", msgHandler.TogglePinMessage)
		channels.POST("/:id/typing", msgHandler.SendTyping)
		channels.POST("/:id/read", msgHandler.MarkRead)
		channels.POST("/:id/participants", msgHandler.AddParticipant)
		channels.DELETE("/:id/participants/:participantId", msgHandler.RemoveParticipant)
		channels.PATCH("/:id/status", msgHandler.UpdateStatus)
		channels.PATCH("/:id/pin", msgHandler.TogglePinChannel)
		channels.PATCH("/:id/mute", msgHandler.ToggleMuteChannel)
	}

	// Templates endpoints
	templates := v1.Group("/templates", authMiddleware)
	{
		templates.POST("", msgHandler.CreateTemplate)
		templates.GET("", msgHandler.ListTemplates)
	}

	// Metrics endpoint
	v1.GET("/metrics", authMiddleware, msgHandler.GetMetrics)

	return r
}
