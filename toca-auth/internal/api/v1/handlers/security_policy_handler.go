package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/service"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
)

type SecurityPolicyHandler struct {
	service *service.SecurityPolicyService
}

func NewSecurityPolicyHandler(policyService *service.SecurityPolicyService) *SecurityPolicyHandler {
	return &SecurityPolicyHandler{service: policyService}
}

type updateSecurityPolicyRequest struct {
	Require2FA *bool `json:"require_2fa"`
}

func (h *SecurityPolicyHandler) GetCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	policy, err := h.service.Get(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, "failed to load security policy")
		return
	}
	response.Success(c, "Security policy retrieved", policy)
}

func (h *SecurityPolicyHandler) UpdateCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req updateSecurityPolicyRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if req.Require2FA == nil {
		response.ValidationError(c, "require_2fa is required")
		return
	}
	actorID, _ := pkgcontext.GetAccountID(c.Request.Context())
	policy, err := h.service.Update(c.Request.Context(), tenantID, service.UpdateSecurityPolicyInput{
		Require2FA: *req.Require2FA,
		UpdatedBy:  actorID,
	})
	if err != nil {
		response.Error(c, http.StatusInternalServerError, "failed to update security policy")
		return
	}
	response.Success(c, "Security policy updated", policy)
}
