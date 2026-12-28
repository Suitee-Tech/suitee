package routes

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
)

func TestCompaniesAndSwitchContextRoleGuard_AllowsUnassignedRejectsCliente(t *testing.T) {
	gin.SetMode(gin.TestMode)

	makeRouter := func(role string) *gin.Engine {
		r := gin.New()
		r.Use(func(c *gin.Context) {
			c.Set("user_id", "user-1")
			c.Set("tenant_id", "user-1")
			if role != "" {
				c.Set("functional_role", role)
			}
			c.Next()
		})
		r.GET("/companies", pkgAuth.RejectFunctionalRoleAllowUnassigned("cliente"), func(c *gin.Context) {
			c.Status(http.StatusOK)
		})
		return r
	}

	// Pre-company-selection operator session (after login/2FA) has empty functional_role.
	wUnassigned := httptest.NewRecorder()
	makeRouter("").ServeHTTP(wUnassigned, httptest.NewRequest(http.MethodGet, "/companies", nil))
	if wUnassigned.Code != http.StatusOK {
		t.Fatalf("expected 200 for unassigned functional_role, got %d", wUnassigned.Code)
	}

	// Portal client session MUST remain blocked.
	wCliente := httptest.NewRecorder()
	makeRouter("cliente").ServeHTTP(wCliente, httptest.NewRequest(http.MethodGet, "/companies", nil))
	if wCliente.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cliente functional_role, got %d", wCliente.Code)
	}

	// Operator session with an agency role stays allowed.
	wAdmin := httptest.NewRecorder()
	makeRouter("admin").ServeHTTP(wAdmin, httptest.NewRequest(http.MethodGet, "/companies", nil))
	if wAdmin.Code != http.StatusOK {
		t.Fatalf("expected 200 for admin functional_role, got %d", wAdmin.Code)
	}
}
