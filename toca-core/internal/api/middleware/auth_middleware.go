package middleware

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/domain/auth"
	appCtx "github.com/oginoino/toca-core/internal/domain/core/context"
	"github.com/oginoino/toca-core/pkg/logger"
	"github.com/oginoino/toca-core/pkg/response"
)

func AuthMiddleware(cfg *app.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Whitelist check
		path := c.Request.URL.Path
		if isPublicEndpoint(path) {
			c.Next()
			return
		}

		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			logger.Warn("Unauthorized access attempt: missing authorization header", map[string]interface{}{
				"ip":     c.ClientIP(),
				"path":   path,
				"method": c.Request.Method,
			})
			response.Unauthorized(c, "authorization header is required")
			c.Abort()
			return
		}

		parts := strings.Split(authHeader, " ")
		if len(parts) != 2 || parts[0] != "Bearer" {
			logger.Warn("Unauthorized access attempt: invalid authorization format", map[string]interface{}{
				"ip":     c.ClientIP(),
				"path":   path,
				"method": c.Request.Method,
			})
			response.Unauthorized(c, "authorization header format must be Bearer {token}")
			c.Abort()
			return
		}

		tokenString := parts[1]

		token, err := jwt.ParseWithClaims(tokenString, &auth.Claims{}, func(token *jwt.Token) (interface{}, error) {
			return []byte(cfg.JWT.Secret), nil
		})

		if err != nil {
			logger.Warn("Unauthorized access attempt: invalid token", map[string]interface{}{
				"ip":     c.ClientIP(),
				"path":   path,
				"method": c.Request.Method,
				"error":  err.Error(),
			})
			response.Unauthorized(c, "invalid token: "+err.Error())
			c.Abort()
			return
		}

		if claims, ok := token.Claims.(*auth.Claims); ok && token.Valid {
			// Check expiration for refresh warning (e.g., if < 5 minutes remaining)
			if claims.ExpiresAt != nil {
				timeRemaining := time.Until(claims.ExpiresAt.Time)
				if timeRemaining < 5*time.Minute && timeRemaining > 0 {
					c.Header("X-Token-Expiring-Soon", "true")
				}
			}

			// Store user info in context
			c.Set("user_id", claims.AccountID)
			c.Set("email", claims.Email)
			c.Set("role", claims.Role)
			c.Set("permission", claims.Permission)
			c.Set("type", claims.Type)
			c.Set("tenant_id", claims.TenantID)

			// Propagate context to request context for use in service/repository layers
			// Using our custom context package keys
			reqCtx := c.Request.Context()
			reqCtx = appCtx.WithAccountID(reqCtx, claims.AccountID)
			reqCtx = appCtx.WithUserEmail(reqCtx, claims.Email)
			reqCtx = appCtx.WithUserRole(reqCtx, claims.Role)
			reqCtx = appCtx.WithUserPermission(reqCtx, claims.Permission)
			reqCtx = appCtx.WithUserType(reqCtx, claims.Type)
			if claims.TenantID != "" {
				reqCtx = appCtx.WithTenantID(reqCtx, claims.TenantID)
			}
			c.Request = c.Request.WithContext(reqCtx)

			c.Next()
		} else {
			logger.Warn("Unauthorized access attempt: invalid token claims", map[string]interface{}{
				"ip":     c.ClientIP(),
				"path":   path,
				"method": c.Request.Method,
			})
			response.Unauthorized(c, "invalid token claims")
			c.Abort()
			return
		}
	}
}

func isPublicEndpoint(path string) bool {
	publicEndpoints := []string{
		"/health",
		"/api/v1/health",
		// Remove /api/v1/company-settings* to enforce authentication
	}

	for _, endpoint := range publicEndpoints {
		if path == endpoint {
			return true
		}
	}
	return false
}

// RequireRole is a middleware to check if the user has the required role
func RequireRole(roles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		userRole, exists := c.Get("role")
		if !exists {
			response.Forbidden(c, "permission denied: role not found")
			c.Abort()
			return
		}

		roleStr, ok := userRole.(string)
		if !ok {
			response.Forbidden(c, "permission denied: invalid role format")
			c.Abort()
			return
		}

		for _, role := range roles {
			if roleStr == role {
				c.Next()
				return
			}
		}

		response.Forbidden(c, "permission denied: insufficient permissions")
		c.Abort()
	}
}
