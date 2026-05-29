package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	service "github.com/oginoino/toca-core/internal/services"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
)

type PermissionsHandler struct {
	settingsService *service.SettingsService
}

func NewPermissionsHandler(settingsService *service.SettingsService) *PermissionsHandler {
	return &PermissionsHandler{settingsService: settingsService}
}

func (h *PermissionsHandler) GetMyPermissions(c *gin.Context) {
	ctx := c.Request.Context()
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		response.Error(c, http.StatusBadRequest, "tenant id not found in context")
		return
	}

	functionalRole, _ := appCtx.GetFunctionalRole(ctx)
	if functionalRole == "" {
		functionalRole = "corretor" // default fallback
	}

	profile, _ := appCtx.GetUserPermission(ctx) // Profile

	permissions, err := h.settingsService.GetEffectivePermissions(ctx, tenantID, functionalRole)
	if err != nil {
		response.Error(c, http.StatusInternalServerError, err.Error())
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"functional_role": functionalRole,
		"profile":         profile,
		"permissions":     permissions,
	})
}
