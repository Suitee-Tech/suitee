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

type GuaranteePolicyHandler struct {
	service            *service.GuaranteePolicyService
	permissionProvider pkgAuth.PermissionProvider
}

func NewGuaranteePolicyHandler(policyService *service.GuaranteePolicyService) *GuaranteePolicyHandler {
	return &GuaranteePolicyHandler{service: policyService}
}

func (h *GuaranteePolicyHandler) WithPermissionProvider(p pkgAuth.PermissionProvider) *GuaranteePolicyHandler {
	h.permissionProvider = p
	return h
}

func sanitizeGuaranteePolicySecrets(p tenantsettings.GuaranteePolicy) tenantsettings.GuaranteePolicy {
	p.BureauBinding.SecretRef = ""
	if len(p.ProviderBindings) > 0 {
		clean := make(map[string]tenantsettings.GuaranteeProviderBinding, len(p.ProviderBindings))
		for k, v := range p.ProviderBindings {
			v.SecretRef = ""
			clean[k] = v
		}
		p.ProviderBindings = clean
	}
	return p
}

type updateGuaranteePolicyRequest struct {
	ExpectedRevision             *int64                                             `json:"expected_revision,omitempty"`
	EnabledTypes                 []string                                           `json:"enabled_types"`
	DefaultIncomeMultiple        *float64                                           `json:"default_income_multiple"`
	OCRConfidenceThreshold       *float64                                           `json:"ocr_confidence_threshold"`
	DocMaxAgeDays                *int                                               `json:"doc_max_age_days"`
	MatriculaMaxAgeDays          *int                                               `json:"matricula_max_age_days"`
	RenewalAlertDays             []int                                              `json:"renewal_alert_days"`
	BlockSignatureWithout        *bool                                              `json:"block_signature_without_guarantee"`
	RequireActiveForKeys         *bool                                              `json:"require_active_for_keys"`
	AllowPendingPostSignKeys     []string                                           `json:"allow_pending_post_sign_types"`
	GuaranteedPayoutTriggerDays  *int                                               `json:"guaranteed_payout_trigger_days"`
	IncludeCommissionInRoyalties *bool                                              `json:"include_commission_in_royalties"`
	ProviderBindings             map[string]tenantsettings.GuaranteeProviderBinding `json:"provider_bindings,omitempty"`
	BureauBinding                *tenantsettings.GuaranteeProviderBinding           `json:"bureau_binding,omitempty"`
}

func (h *GuaranteePolicyHandler) GetInternal(c *gin.Context) {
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
		response.InternalServerError(c, "failed to load guarantee policy")
		return
	}
	canManage := h.permissionProvider != nil && pkgAuth.HasPermission(c, h.permissionProvider, "settings:manage_rent_analysis")
	if !canManage {
		policy = sanitizeGuaranteePolicySecrets(policy)
	}
	response.Success(c, "Guarantee policy retrieved", policy)
}

func (h *GuaranteePolicyHandler) GetCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	policy, err := h.service.Get(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, "failed to load guarantee policy")
		return
	}
	canManage := h.permissionProvider != nil && pkgAuth.HasPermission(c, h.permissionProvider, "settings:manage_rent_analysis")
	if !canManage {
		policy = sanitizeGuaranteePolicySecrets(policy)
	}
	response.Success(c, "Guarantee policy retrieved", policy)
}

func (h *GuaranteePolicyHandler) UpdateCurrent(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req updateGuaranteePolicyRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	current, err := h.service.Get(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, "failed to load current guarantee policy")
		return
	}

	candidate := current
	if req.EnabledTypes != nil {
		candidate.EnabledTypes = req.EnabledTypes
	}
	if req.DefaultIncomeMultiple != nil {
		candidate.DefaultIncomeMultiple = *req.DefaultIncomeMultiple
	}
	if req.OCRConfidenceThreshold != nil {
		candidate.OCRConfidenceThreshold = *req.OCRConfidenceThreshold
	}
	if req.DocMaxAgeDays != nil {
		candidate.DocMaxAgeDays = *req.DocMaxAgeDays
	}
	if req.MatriculaMaxAgeDays != nil {
		candidate.MatriculaMaxAgeDays = *req.MatriculaMaxAgeDays
	}
	if req.RenewalAlertDays != nil {
		candidate.RenewalAlertDays = req.RenewalAlertDays
	}
	if req.BlockSignatureWithout != nil {
		candidate.BlockSignatureWithout = *req.BlockSignatureWithout
	}
	if req.RequireActiveForKeys != nil {
		candidate.RequireActiveForKeys = *req.RequireActiveForKeys
	}
	if req.AllowPendingPostSignKeys != nil {
		candidate.AllowPendingPostSignKeys = req.AllowPendingPostSignKeys
	}
	if req.GuaranteedPayoutTriggerDays != nil {
		candidate.GuaranteedPayoutTriggerDays = *req.GuaranteedPayoutTriggerDays
	}
	if req.IncludeCommissionInRoyalties != nil {
		candidate.IncludeCommissionInRoyalties = *req.IncludeCommissionInRoyalties
	}
	if req.ProviderBindings != nil {
		merged := make(map[string]tenantsettings.GuaranteeProviderBinding, len(candidate.ProviderBindings)+len(req.ProviderBindings))
		for k, v := range candidate.ProviderBindings {
			merged[k] = v
		}
		for k, v := range req.ProviderBindings {
			if v.Code == "" && v.SecretRef == "" {
				delete(merged, k)
				continue
			}
			merged[k] = v
		}
		candidate.ProviderBindings = merged
	}
	if req.BureauBinding != nil {
		candidate.BureauBinding = *req.BureauBinding
	}

	normalized, err := candidate.Normalize()
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	actorID, _ := pkgcontext.GetAccountID(c.Request.Context())
	expectedRev := req.ExpectedRevision
	if expectedRev == nil {
		rev := current.Revision
		expectedRev = &rev
	}
	updated, err := h.service.UpdateWithRevision(c.Request.Context(), tenantID, normalized, actorID, expectedRev)
	if err != nil {
		if errors.Is(err, tenantsettings.ErrGuaranteePolicyConflict) {
			response.Error(c, http.StatusConflict, "Política de garantias alterada por outro usuário. Recarregue a página e tente novamente.")
			return
		}
		response.Error(c, http.StatusInternalServerError, "failed to update guarantee policy")
		return
	}
	response.Success(c, "Guarantee policy updated", updated)
}
