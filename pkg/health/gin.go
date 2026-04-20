package health

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func RegisterGin(r *gin.Engine, serviceName string, readiness *ReadinessChecker) {
	r.GET("/live", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": serviceName})
	})

	r.GET("/ready", func(c *gin.Context) {
		if readiness == nil {
			c.JSON(http.StatusOK, gin.H{"status": "ok", "service": serviceName})
			return
		}

		ok, details := readiness.IsReady(c.Request.Context())
		if ok {
			c.JSON(http.StatusOK, gin.H{"status": "ok", "service": serviceName, "checks": details})
			return
		}

		c.JSON(http.StatusServiceUnavailable, gin.H{"status": "not_ready", "service": serviceName, "checks": details})
	})
}

