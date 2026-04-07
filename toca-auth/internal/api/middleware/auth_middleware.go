package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca/pkg/response"
)

func AuthMiddleware(cfg *app.Config) gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			response.Unauthorized(c, "authorization header is required")
			c.Abort()
			return
		}

		parts := strings.Split(authHeader, " ")
		if len(parts) != 2 || parts[0] != "Bearer" {
			response.Unauthorized(c, "authorization header format must be Bearer {token}")
			c.Abort()
			return
		}

		tokenString := parts[1]

		token, err := jwt.ParseWithClaims(tokenString, &auth.Claims{}, func(token *jwt.Token) (interface{}, error) {
			return []byte(cfg.JWT.Secret), nil
		})

		if err != nil {
			response.Unauthorized(c, "invalid token: "+err.Error())
			c.Abort()
			return
		}

		if claims, ok := token.Claims.(*auth.Claims); ok && token.Valid {
			c.Set("user_id", claims.AccountID) // Account ID
			c.Set("email", claims.Email)
			c.Set("role", claims.Role)
			c.Set("permission", claims.Permission)
			c.Set("type", claims.Type)
			if claims.TenantID != "" {
				c.Set("tenant_id", claims.TenantID)
			}
			if claims.SessionID != "" {
				c.Set("session_id", claims.SessionID)
			}
			if claims.ID != "" { // RegisteredClaims.ID = JTI
				c.Set("jti", claims.ID)
			}
			c.Next()
		} else {
			response.Unauthorized(c, "invalid token claims")
			c.Abort()
			return
		}
	}
}
