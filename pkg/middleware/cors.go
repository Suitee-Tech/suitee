package middleware

import (
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
)

// SetupCORS returns a gin middleware that applies the project's standard
// CORS posture from a config.CORSConfig.
//
// The wildcard nuance: gin-contrib/cors refuses to combine AllowOrigins
// and AllowAllOrigins. So when origins is exactly ["*"] we flip the
// AllowAllOrigins flag and clear AllowOrigins — every caller used to
// reimplement this check, so it lives here once.
//
// MaxAge defaults to 12h (the longest preflight cache value browsers
// universally honor). pkg/config validates the wildcard+credentials
// combo at boot, so this factory trusts its input.
func SetupCORS(cfg config.CORSConfig) gin.HandlerFunc {
	c := cors.DefaultConfig()
	c.AllowOrigins = cfg.AllowedOrigins
	c.AllowMethods = cfg.AllowedMethods
	c.AllowHeaders = append(append([]string(nil), cfg.AllowedHeaders...), RequestIDHeader)
	c.ExposeHeaders = []string{RequestIDHeader}
	c.AllowCredentials = cfg.AllowCredentials
	c.MaxAge = 12 * time.Hour

	if len(cfg.AllowedOrigins) == 1 && cfg.AllowedOrigins[0] == "*" {
		c.AllowAllOrigins = true
		c.AllowOrigins = nil
	}

	return cors.New(c)
}
