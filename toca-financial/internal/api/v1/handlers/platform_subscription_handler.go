package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of the platform_subscription package for Swagger.
var _ = platform_subscription.PlatformSubscription{}

type PlatformSubscriptionHandler struct {
	service *service.PlatformSubscriptionService
}

func NewPlatformSubscriptionHandler(svc *service.PlatformSubscriptionService) *PlatformSubscriptionHandler {
	return &PlatformSubscriptionHandler{service: svc}
}

// GetStatus returns the tenant's platform subscription for the in-app banner.
// Readable by any authenticated tenant user — it never gates access. A null
// data payload means the tenant has not subscribed yet.
// @Router /platform-subscription [get]
func (h *PlatformSubscriptionHandler) GetStatus(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	sub, err := h.service.GetStatus(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Platform subscription retrieved", sub)
}

// ListPlans returns the Toca platform plan catalog.
// @Router /platform-subscription/plans [get]
func (h *PlatformSubscriptionHandler) ListPlans(c *gin.Context) {
	response.Success(c, "Platform plans retrieved", h.service.ListPlans())
}

type SubscribeRequest struct {
	PlanTier string `json:"plan_tier" binding:"required"`
	Customer struct {
		Name      string `json:"name" binding:"required"`
		Email     string `json:"email" binding:"required,email"`
		TaxID     string `json:"tax_id" binding:"required"`
		Cellphone string `json:"cellphone"`
	} `json:"customer" binding:"required"`
}

// Subscribe enrolls the tenant in a Toca platform plan via Abacate Pay.
// @Router /platform-subscription/subscribe [post]
func (h *PlatformSubscriptionHandler) Subscribe(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}
	var req SubscribeRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	sub, err := h.service.Subscribe(c.Request.Context(), tenantID, req.PlanTier, abacate.CustomerInfo{
		Name:      req.Customer.Name,
		Email:     req.Customer.Email,
		TaxID:     req.Customer.TaxID,
		Cellphone: req.Customer.Cellphone,
	})
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Created(c, "Platform subscription created", sub)
}

// Sync refreshes platform subscription statuses from Abacate Pay.
// @Router /platform-subscription/sync [post]
func (h *PlatformSubscriptionHandler) Sync(c *gin.Context) {
	updated, err := h.service.SyncAll(c.Request.Context())
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	response.Success(c, "Platform subscriptions synced", gin.H{"updated": updated})
}
