package middleware

import (
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca/pkg/logger"
)

func SetupCORS(cfg app.Config) gin.HandlerFunc {
	config := cors.DefaultConfig()
	config.AllowOrigins = cfg.CORS.AllowedOrigins
	config.AllowMethods = cfg.CORS.AllowedMethods
	config.AllowHeaders = cfg.CORS.AllowedHeaders
	config.AllowCredentials = cfg.CORS.AllowCredentials
	config.MaxAge = 12 * time.Hour

	// If AllowOrigins is ["*"], we need to use AllowAllOrigins: true for better compatibility
	if len(cfg.CORS.AllowedOrigins) == 1 && cfg.CORS.AllowedOrigins[0] == "*" {
		config.AllowAllOrigins = true
		config.AllowOrigins = nil // AllowAllOrigins overrides AllowOrigins
	}

	return cors.New(config)
}

func Logger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		path := c.Request.URL.Path
		raw := c.Request.URL.RawQuery

		c.Next()

		latency := time.Since(start)
		clientIP := c.ClientIP()
		method := c.Request.Method
		statusCode := c.Writer.Status()
		errorMessage := c.Errors.ByType(gin.ErrorTypePrivate).String()

		if raw != "" {
			path = path + "?" + raw
		}

		msg := "Request"
		fields := []any{
			"status", statusCode,
			"latency", latency,
			"ip", clientIP,
			"method", method,
			"path", path,
		}

		if errorMessage != "" {
			fields = append(fields, "error", errorMessage)
			logger.Error(msg, fields...)
		} else {
			logger.Info(msg, fields...)
		}
	}
}

func Recovery() gin.HandlerFunc {
	return gin.CustomRecovery(func(c *gin.Context, recovered any) {
		if err, ok := recovered.(string); ok {
			logger.Error("panic recovered", "error", err)
			c.AbortWithStatusJSON(500, gin.H{"error": "Internal Server Error"})
		} else {
			logger.Error("panic recovered", "error", "unknown panic")
			c.AbortWithStatusJSON(500, gin.H{"error": "Internal Server Error"})
		}
	})
}
