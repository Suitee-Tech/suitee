package auth

import (
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
)

// Claims defines the JWT claims structure
type Claims struct {
	jwt.RegisteredClaims
	AccountID        string   `json:"account_id"`
	Email            string   `json:"email"`
	Name             string   `json:"name,omitempty"`
	AvatarURL        string   `json:"avatar_url,omitempty"`
	Role             string   `json:"role"`
	Permission       string   `json:"permission"`
	Type             string   `json:"type"` // individual or company
	TenantID         string   `json:"tenant_id,omitempty"`
	PartnerTenantIDs []string `json:"partner_tenant_ids,omitempty"`
}

// Config defines the configuration for the auth middleware
type Config struct {
	JWTSecret string
}

// Middleware creates a new auth middleware
func Middleware(cfg Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Whitelist check
		path := c.Request.URL.Path
		if isPublicEndpoint(path) {
			c.Next()
			return
		}

		authHeader := c.GetHeader("Authorization")
		tokenString := ""

		if authHeader != "" {
			parts := strings.Split(authHeader, " ")
			if len(parts) == 2 && parts[0] == "Bearer" {
				tokenString = parts[1]
			}
		} else {
			// Fallback to query parameter for WebSockets
			tokenString = c.Query("token")
		}

		if tokenString == "" {
			logger.Warn("Unauthorized access attempt: missing token", map[string]interface{}{
				"ip":     c.ClientIP(),
				"path":   path,
				"method": c.Request.Method,
			})
			response.Unauthorized(c, "authorization token is required")
			c.Abort()
			return
		}

		token, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(token *jwt.Token) (interface{}, error) {
			return []byte(cfg.JWTSecret), nil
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

		if claims, ok := token.Claims.(*Claims); ok && token.Valid {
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
			c.Set("name", claims.Name)
			c.Set("avatar_url", claims.AvatarURL)
			c.Set("role", claims.Role)
			c.Set("permission", claims.Permission)
			c.Set("type", claims.Type)
			c.Set("tenant_id", claims.TenantID)
			c.Set("partner_tenant_ids", claims.PartnerTenantIDs)

			// Propagate context to request context for use in service/repository layers
			reqCtx := c.Request.Context()
			reqCtx = context.WithAccountID(reqCtx, claims.AccountID)
			reqCtx = context.WithUserEmail(reqCtx, claims.Email)
			reqCtx = context.WithUserName(reqCtx, claims.Name)
			reqCtx = context.WithAvatarURL(reqCtx, claims.AvatarURL)
			reqCtx = context.WithUserRole(reqCtx, claims.Role)
			reqCtx = context.WithUserPermission(reqCtx, claims.Permission)
			reqCtx = context.WithUserType(reqCtx, claims.Type)
			reqCtx = context.WithTenantID(reqCtx, claims.TenantID)
			reqCtx = context.WithPartnerTenantIDs(reqCtx, claims.PartnerTenantIDs)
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
		// Add other public endpoints here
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
