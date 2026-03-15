package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/domain/auth"
	"github.com/stretchr/testify/assert"
)

func TestAuthMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	cfg := &app.Config{
		JWT: app.JWTConfig{
			Secret: "test-secret",
		},
	}

	t.Run("Valid Token", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		r.GET("/protected", func(c *gin.Context) {
			userID, _ := c.Get("user_id")
			c.JSON(http.StatusOK, gin.H{"user_id": userID})
		})

		token := jwt.NewWithClaims(jwt.SigningMethodHS256, auth.Claims{
			RegisteredClaims: jwt.RegisteredClaims{
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
			},
			AccountID: "user123",
			Role:      "user",
		})
		tokenString, _ := token.SignedString([]byte(cfg.JWT.Secret))

		req, _ := http.NewRequest("GET", "/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tokenString)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusOK, w.Code)
		assert.Contains(t, w.Body.String(), "user123")
	})

	t.Run("Missing Header", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		r.GET("/protected", func(c *gin.Context) {})

		req, _ := http.NewRequest("GET", "/protected", nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusUnauthorized, w.Code)
	})

	t.Run("Invalid Token Format", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		r.GET("/protected", func(c *gin.Context) {})

		req, _ := http.NewRequest("GET", "/protected", nil)
		req.Header.Set("Authorization", "InvalidFormat")
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusUnauthorized, w.Code)
	})

	t.Run("Expired Token", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		r.GET("/protected", func(c *gin.Context) {})

		token := jwt.NewWithClaims(jwt.SigningMethodHS256, auth.Claims{
			RegisteredClaims: jwt.RegisteredClaims{
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(-time.Hour)),
			},
			AccountID: "user123",
		})
		tokenString, _ := token.SignedString([]byte(cfg.JWT.Secret))

		req, _ := http.NewRequest("GET", "/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tokenString)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusUnauthorized, w.Code)
	})

	t.Run("Public Endpoint", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		// Mocking the public endpoint check logic which relies on exact path matching in the middleware
		// Since we hardcoded "/api/v1/health" in the middleware, we test that path.
		r.GET("/api/v1/health", func(c *gin.Context) {
			c.Status(http.StatusOK)
		})

		req, _ := http.NewRequest("GET", "/api/v1/health", nil)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusOK, w.Code)
	})
	
	t.Run("Expiring Soon Warning", func(t *testing.T) {
		r := gin.New()
		r.Use(AuthMiddleware(cfg))
		r.GET("/protected", func(c *gin.Context) {
			c.Status(http.StatusOK)
		})

		token := jwt.NewWithClaims(jwt.SigningMethodHS256, auth.Claims{
			RegisteredClaims: jwt.RegisteredClaims{
				ExpiresAt: jwt.NewNumericDate(time.Now().Add(4 * time.Minute)), // < 5 minutes
			},
			AccountID: "user123",
		})
		tokenString, _ := token.SignedString([]byte(cfg.JWT.Secret))

		req, _ := http.NewRequest("GET", "/protected", nil)
		req.Header.Set("Authorization", "Bearer "+tokenString)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)

		assert.Equal(t, http.StatusOK, w.Code)
		assert.Equal(t, "true", w.Header().Get("X-Token-Expiring-Soon"))
	})
}
