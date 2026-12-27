package handlers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/pagination"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-ops/internal/models/key"
	"github.com/oginoino/toca/toca-ops/internal/models/opserrors"
	"github.com/oginoino/toca/toca-ops/internal/services"
)

type KeyHandler struct {
	service            *services.KeyService
	permissionProvider auth.PermissionProvider
}

func NewKeyHandler(svc *services.KeyService) *KeyHandler {
	return &KeyHandler{service: svc}
}

func (h *KeyHandler) WithPermissionProvider(p auth.PermissionProvider) *KeyHandler {
	h.permissionProvider = p
	return h
}

type CreateKeyRequest struct {
	PropertyID string `json:"property_id" binding:"required"`
	Code       string `json:"code" binding:"required"`
	Location   string `json:"location" binding:"required"`
	Notes      string `json:"notes"`
}

type CheckOutRequest struct {
	CheckedOutBy          string `json:"checked_out_by" binding:"required"`
	OverrideGuaranteeGate bool   `json:"override_guarantee_gate,omitempty"`
	OverrideReason        string `json:"override_reason,omitempty"`
}

func (h *KeyHandler) Create(c *gin.Context) {
	var req CreateKeyRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	k := key.New(req.PropertyID, req.Code, req.Location, req.Notes, tenantID)

	if err := h.service.Create(c.Request.Context(), k); err != nil {
		response.InternalError(c, err)
		return
	}

	response.Created(c, "Key created successfully", k)
}

func (h *KeyHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	k, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	response.Success(c, "Key retrieved successfully", k)
}

func (h *KeyHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if _, err := h.service.GetByID(c.Request.Context(), tenantID, id); err != nil {
		response.NotFound(c, err.Error())
		return
	}

	if err := h.service.Delete(c.Request.Context(), tenantID, id); err != nil {
		response.InternalError(c, err)
		return
	}

	response.Success(c, "Key deleted successfully", nil)
}

func (h *KeyHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	limit, offset, page := pagination.NormalizeOffsetLimit(limit, offset, 50, 200)
	propertyID := c.Query("property_id")
	status := c.Query("status")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	keys, total, err := h.service.List(c.Request.Context(), tenantID, propertyID, status, limit, offset)
	if err != nil {
		if isNotImplemented(err) {
			response.Paginated(c, "Keys retrieved successfully", []*key.Key{}, page, int(limit), 0)
			return
		}
		response.InternalError(c, err)
		return
	}

	response.Paginated(c, "Keys retrieved successfully", keys, page, int(limit), total)
}

func (h *KeyHandler) CheckOut(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req CheckOutRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	if _, err := h.service.GetByID(c.Request.Context(), tenantID, id); err != nil {
		response.NotFound(c, err.Error())
		return
	}

	if req.OverrideGuaranteeGate {
		canOverride := h.permissionProvider != nil &&
			(auth.HasPermission(c, h.permissionProvider, "deals:approve") ||
				auth.HasPermission(c, h.permissionProvider, "settings:manage_rent_analysis"))
		if !canOverride {
			response.Forbidden(c, "permissão de aprovação necessária para liberar chaves com garantia pendente")
			return
		}
		reasonLen := len([]rune(strings.TrimSpace(req.OverrideReason)))
		if reasonLen < 10 || reasonLen > 500 {
			response.ValidationError(c, "override_reason deve ter entre 10 e 500 caracteres")
			return
		}
	}

	k, err := h.service.CheckOutWithOptions(c.Request.Context(), tenantID, id, req.CheckedOutBy, req.OverrideGuaranteeGate, req.OverrideReason)
	if err != nil {
		if errors.Is(err, opserrors.ErrConcurrentModification) {
			response.Error(c, http.StatusConflict, err.Error())
			return
		}
		response.ValidationError(c, err.Error())
		return
	}
	if req.OverrideGuaranteeGate {
		actorID, _ := context.GetAccountID(c.Request.Context())
		audit.Record(c.Request.Context(), audit.Entry{
			Action:     "key.checkout_guarantee_override",
			EntityType: "Key",
			EntityID:   id,
			After: map[string]any{
				"checked_out_by": req.CheckedOutBy,
				"overridden_by":  actorID,
				"reason":         strings.TrimSpace(req.OverrideReason),
			},
		})
	}

	response.Success(c, "Key checked out successfully", k)
}

func (h *KeyHandler) CheckIn(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if _, err := h.service.GetByID(c.Request.Context(), tenantID, id); err != nil {
		response.NotFound(c, err.Error())
		return
	}

	k, err := h.service.CheckIn(c.Request.Context(), tenantID, id)
	if err != nil {
		if errors.Is(err, opserrors.ErrConcurrentModification) {
			response.Error(c, http.StatusConflict, err.Error())
			return
		}
		response.ValidationError(c, err.Error())
		return
	}

	response.Success(c, "Key checked in successfully", k)
}
