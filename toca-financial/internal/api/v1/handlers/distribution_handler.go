package handlers

import (
	"errors"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/domain/distribution"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of the distribution package for Swagger.
var _ = distribution.Distribution{}

type DistributionHandler struct {
	service *service.DistributionService
}

func NewDistributionHandler(svc *service.DistributionService) *DistributionHandler {
	return &DistributionHandler{service: svc}
}

// List returns the tenant's distributions, optionally filtered by kind/status.
// @Router /distributions [get]
func (h *DistributionHandler) List(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	items, total, err := h.service.ListDistributions(c.Request.Context(), tenantID, c.Query("kind"), c.Query("status"), limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if limit <= 0 {
		limit = 50
	}
	page := int((offset / limit) + 1)
	response.Paginated(c, "Distributions retrieved successfully", items, page, int(limit), total)
}

// GetByID returns a single distribution.
// @Router /distributions/{id} [get]
func (h *DistributionHandler) GetByID(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	d, err := h.service.GetDistribution(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		h.writeErr(c, err)
		return
	}
	response.Success(c, "Distribution retrieved successfully", d)
}

type PayItemRequest struct {
	Note string `json:"note"`
}

// PayItem settles one distribution item manually ("baixa manual").
// @Router /distributions/{id}/items/{itemId}/pay [post]
func (h *DistributionHandler) PayItem(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req PayItemRequest
	_ = c.ShouldBindJSON(&req) // body is optional
	actor, _ := context.GetAccountID(c.Request.Context())
	if actor == "" {
		actor = "system"
	}
	d, err := h.service.MarkItemPaid(c.Request.Context(), tenantID, c.Param("id"), c.Param("itemId"), actor, req.Note)
	if err != nil {
		h.writeErr(c, err)
		return
	}
	response.Success(c, "Distribution item marked paid", d)
}

type CreateRoyaltyAgreementRequest struct {
	FranchisorName string     `json:"franchisor_name" binding:"required"`
	FranchisorID   string     `json:"franchisor_id"`
	AmountCents    int64      `json:"amount_cents" binding:"required,gt=0"`
	Cadence        string     `json:"cadence" binding:"required"`
	FirstRunAt     *time.Time `json:"first_run_at"`
}

// CreateRoyaltyAgreement registers a recurring franchise-royalty obligation.
// @Router /royalty-agreements [post]
func (h *DistributionHandler) CreateRoyaltyAgreement(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req CreateRoyaltyAgreementRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	var firstRun time.Time
	if req.FirstRunAt != nil {
		firstRun = *req.FirstRunAt
	}
	a, err := h.service.CreateRoyaltyAgreement(c.Request.Context(), tenantID, req.FranchisorName, req.FranchisorID, req.AmountCents, req.Cadence, firstRun)
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}
	response.Created(c, "Royalty agreement created", a)
}

// ListRoyaltyAgreements returns the tenant's royalty agreements.
// @Router /royalty-agreements [get]
func (h *DistributionHandler) ListRoyaltyAgreements(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	items, total, err := h.service.ListRoyaltyAgreements(c.Request.Context(), tenantID, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if limit <= 0 {
		limit = 50
	}
	page := int((offset / limit) + 1)
	response.Paginated(c, "Royalty agreements retrieved successfully", items, page, int(limit), total)
}

// GetRoyaltyAgreement returns a single royalty agreement.
// @Router /royalty-agreements/{id} [get]
func (h *DistributionHandler) GetRoyaltyAgreement(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	a, err := h.service.GetRoyaltyAgreement(c.Request.Context(), tenantID, c.Param("id"))
	if err != nil {
		h.writeErr(c, err)
		return
	}
	response.Success(c, "Royalty agreement retrieved successfully", a)
}

// DeactivateRoyaltyAgreement stops an agreement from generating distributions.
// @Router /royalty-agreements/{id} [delete]
func (h *DistributionHandler) DeactivateRoyaltyAgreement(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	if err := h.service.DeactivateRoyaltyAgreement(c.Request.Context(), tenantID, c.Param("id")); err != nil {
		h.writeErr(c, err)
		return
	}
	response.Success(c, "Royalty agreement deactivated", nil)
}

func (h *DistributionHandler) writeErr(c *gin.Context, err error) {
	switch {
	case err.Error() == "distribution not found",
		err.Error() == "royalty agreement not found",
		errors.Is(err, distribution.ErrItemNotFound):
		response.NotFound(c, err.Error())
	case errors.Is(err, distribution.ErrItemPaid),
		errors.Is(err, distribution.ErrVoided),
		errors.Is(err, distribution.ErrNoItems):
		response.ValidationError(c, err.Error())
	default:
		response.InternalServerError(c, err.Error())
	}
}
