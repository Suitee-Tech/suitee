package service

import (
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// generateServiceJWT creates a JWT token for service-to-service communication
func generateServiceJWT(tenantID, jwtSecret string) (string, error) {
	claims := jwt.MapClaims{
		"sub":       "toca-portal-service",
		"account_id": "toca-portal-service",
		"email":     "portal@toca.internal",
		"name":      "Portal Service",
		"role":      "service",
		"type":      "service",
		"tenant_id": tenantID,
		"exp":       time.Now().Add(5 * time.Minute).Unix(),
		"iat":       time.Now().Unix(),
	}

	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString([]byte(jwtSecret))
}
