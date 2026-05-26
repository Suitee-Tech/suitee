package middleware

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/logger"
)

// SetupLogger returns a gin middleware that emits one structured log
// line per request via pkg/logger. Fields: status, latency, ip, method,
// path. Private gin.Errors collected during the request are flattened
// into an "error" attribute when present and the line is upgraded to
// Error level.
//
// Uses the *Context logger methods so trace_id / request_id / tenant_id
// / user_id attached upstream (pkg/middleware.RequestID, the auth
// middleware, OTEL spans) flow into every log line automatically via
// pkg/logger's ContextHandler.
func SetupLogger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		path := c.Request.URL.Path
		raw := c.Request.URL.RawQuery

		c.Next()

		latency := time.Since(start)
		statusCode := c.Writer.Status()
		errorMessage := c.Errors.ByType(gin.ErrorTypePrivate).String()

		if raw != "" {
			path = path + "?" + raw
		}

		fields := []any{
			"status", statusCode,
			"latency", latency,
			"ip", c.ClientIP(),
			"method", c.Request.Method,
			"path", path,
		}

		ctx := c.Request.Context()
		if errorMessage != "" {
			fields = append(fields, "error", errorMessage)
			logger.ErrorContext(ctx, "Request", fields...)
		} else {
			logger.InfoContext(ctx, "Request", fields...)
		}
	}
}
