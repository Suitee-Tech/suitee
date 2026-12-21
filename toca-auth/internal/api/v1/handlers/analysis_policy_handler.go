package handlers

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca-auth/internal/service"
	pkgAuth "github.com/oginoino/toca/pkg/auth"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
)

type AnalysisPolicyHandler struct {
	service *service.AnalysisPolicyService
}

func NewAnalysisPolicyHandler(policyService *service.AnalysisPolicyService) *AnalysisPolicyHandler {
	return &AnalysisPolicyHandler{service: policyService}
}

type updateAnalysisPolicyRequest struct {
	SpouseInheritsPrincipal *bool                              `json:"spouse_inherits_principal"`
	Rules                   tenantsettings.AnalysisPolicyRules `json:"rules"`
}

func (h *AnalysisPolicyHandler) GetInternal(c *gin.Context) {
	tenantID, err := pkgAuth.ResolveTenantForInternalRequest(c, c.Param("tenant_id"))
	if err != nil {
		switch {
		case errors.Is(err, pkgAuth.ErrInternalCrossTenant):
			response.Forbidden(c, err.Error())
		case errors.Is(err, pkgAuth.ErrInternalTenantRequired):
			response.ValidationError(c, err.Error())
		default:
			response.Unauthorized(c, err.Error())
		}
		return
	}
	if _, err := uuid.Parse(tenantID); err != nil {
		response.ValidationError(c, "valid tenant_id is required")
		return
	}

	policy, err := h.service.Get(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, "failed to load analysis policy")
		return
	}
	response.Success(c, "Analysis policy retrieved", policy)
}

func (h *AnalysisPolicyHandler) GetCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	policy, err := h.service.Get(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, "failed to load analysis policy")
		return
	}
	response.Success(c, "Analysis policy retrieved", policy)
}

func (h *AnalysisPolicyHandler) UpdateCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req updateAnalysisPolicyRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if req.SpouseInheritsPrincipal == nil {
		response.ValidationError(c, "spouse_inherits_principal is required")
		return
	}

	if _, err := tenantsettings.NormalizeAnalysisPolicyRules(req.Rules); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	actorID, _ := pkgcontext.GetAccountID(c.Request.Context())
	policy, err := h.service.Update(c.Request.Context(), tenantID, service.UpdateAnalysisPolicyInput{
		SpouseInheritsPrincipal: *req.SpouseInheritsPrincipal,
		Rules:                   req.Rules,
		UpdatedBy:               actorID,
	})
	if err != nil {
		response.Error(c, http.StatusInternalServerError, "failed to update analysis policy")
		return
	}
	response.Success(c, "Analysis policy updated", policy)
}

type updateAnalysisPolicyScopeRequest struct {
	SpouseInheritsPrincipal *bool                            `json:"spouse_inherits_principal"`
	Rules                   tenantsettings.AnalysisRoleRules `json:"rules"`
}

func (h *AnalysisPolicyHandler) updateScope(c *gin.Context, dealType string) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req updateAnalysisPolicyScopeRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if req.SpouseInheritsPrincipal == nil {
		response.ValidationError(c, "spouse_inherits_principal is required")
		return
	}
	if _, err := tenantsettings.NormalizeAnalysisScopeRules(dealType, req.Rules); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	actorID, _ := pkgcontext.GetAccountID(c.Request.Context())
	policy, err := h.service.UpdateScope(c.Request.Context(), tenantID, service.UpdateAnalysisPolicyScopeInput{
		DealType:                dealType,
		SpouseInheritsPrincipal: *req.SpouseInheritsPrincipal,
		Rules:                   req.Rules,
		UpdatedBy:               actorID,
	})
	if err != nil {
		response.Error(c, http.StatusInternalServerError, "failed to update analysis policy")
		return
	}
	response.Success(c, "Analysis policy updated", policy)
}

func (h *AnalysisPolicyHandler) UpdateSale(c *gin.Context) {
	h.updateScope(c, "SALE")
}

func (h *AnalysisPolicyHandler) UpdateRent(c *gin.Context) {
	h.updateScope(c, "RENT")
}
