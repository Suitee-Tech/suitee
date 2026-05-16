package middleware

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
)

// DefaultRequestTimeout caps a single inbound HTTP request at 30 seconds
// when no explicit value is provided. Picked deliberately above the
// frontend axios client's 20s ceiling so the client always sees an
// explicit error before this kicks in. Services with heavier endpoints
// (PDF generation, batch jobs) can override via RequestTimeout(custom).
const DefaultRequestTimeout = 30 * time.Second

// RequestTimeout wraps each request's context.Context with a hard
// deadline. When the deadline expires the context cancels — downstream
// SQL queries abort (database/sql honors ctx.Done()), HTTP clients abort,
// and the handler returns. If the handler hasn't already written a
// response, the middleware emits HTTP 504 with the request_id (when
// available) so operators can correlate the timeout with logs.
//
// Pass 0 (or a negative duration) to fall back to DefaultRequestTimeout.
//
// Why this exists: a single hung downstream (slow upstream API, Postgres
// row lock, stuck RabbitMQ publish) otherwise holds the goroutine + pool
// conn forever and other requests pile up behind it. Bounded deadlines
// turn "infinite hang" into "fast 504", which is recoverable. Pair with
// HTTP client timeouts (`pkg/clients` already enforces a 10s default).
func RequestTimeout(timeout time.Duration) gin.HandlerFunc {
	if timeout <= 0 {
		timeout = DefaultRequestTimeout
	}
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), timeout)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)

		done := make(chan struct{})
		go func() {
			defer close(done)
			c.Next()
		}()

		select {
		case <-done:
			// Handler returned within the budget — nothing to do.
		case <-ctx.Done():
			// Deadline hit before the handler returned. Cancel propagates
			// to in-flight work; surface 504 to the caller. Log with the
			// request_id so this connects back to whatever the client
			// saw.
			reqID := pkgctx.GetRequestID(ctx)
			logger.WarnContext(ctx, "request timeout",
				"timeout", timeout.String(),
				"path", c.Request.URL.Path,
				"method", c.Request.Method,
				"request_id", reqID,
			)
			if !c.Writer.Written() {
				c.AbortWithStatusJSON(http.StatusGatewayTimeout, gin.H{
					"error":      "request timeout",
					"timeout":    timeout.String(),
					"request_id": reqID,
				})
			}
		}
	}
}
