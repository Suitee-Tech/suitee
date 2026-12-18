package middleware

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
)

// CheckPlanQuota verifies a metered resource quota ("leads", "properties", "users")
// before creation and aborts the Gin request with 402/403/503 if denied.
// Returns true when the request is allowed to proceed.
func CheckPlanQuota(c *gin.Context, finClient *clients.FinancialClient, tenantID, resource, unavailableMsg string) bool {
	if finClient == nil || strings.TrimSpace(tenantID) == "" {
		return true
	}
	if err := finClient.EnsureQuota(c.Request.Context(), tenantID, resource); err != nil {
		if response.RespondIfPlanDenied(c, err) {
			return false
		}
		response.PlanDenied(c, http.StatusServiceUnavailable, "plan_access_unavailable", unavailableMsg, nil)
		return false
	}
	return true
}

// RequirePlanFeature enforces a platform plan feature for requests carrying a
// verified tenant ID in context. Transient outages preserve GET/HEAD reads unless
// failClosedOnReads is true.
func RequirePlanFeature(finClient *clients.FinancialClient, feature string, failClosedOnReads bool, unavailableMsg string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if finClient == nil {
			c.Next()
			return
		}
		tenantID, err := pkgctx.GetTenantID(c.Request.Context())
		if err != nil || strings.TrimSpace(tenantID) == "" {
			c.Next()
			return
		}
		if fErr := finClient.EnsureFeature(c.Request.Context(), tenantID, feature); fErr != nil {
			if response.RespondIfPlanDenied(c, fErr) {
				c.Abort()
				return
			}
			if failClosedOnReads || (c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead) {
				response.PlanDenied(c, http.StatusServiceUnavailable, "plan_access_unavailable", unavailableMsg, nil)
				c.Abort()
				return
			}
		}
		c.Next()
	}
}
