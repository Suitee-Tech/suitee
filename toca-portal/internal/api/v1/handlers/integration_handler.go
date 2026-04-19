package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/service"
)

type IntegrationHandler struct {
	service *service.IntegrationService
}

func NewIntegrationHandler(service *service.IntegrationService) *IntegrationHandler {
	return &IntegrationHandler{service: service}
}

type CreateIntegrationRequest struct {
	Portal          integration.PortalType       `json:"portal" binding:"required,oneof=zap_imoveis olx_grupo_zap vivareal"`
	ContactName     string                       `json:"contact_name" binding:"required"`
	ContactEmail    string                       `json:"contact_email" binding:"required,email"`
	ContactPhone    string                       `json:"contact_phone" binding:"required"`
	SyncFrequency   string                       `json:"sync_frequency" binding:"required,oneof=6h 12h 24h"`
	PublicationType string                       `json:"publication_type" binding:"required,oneof=STANDARD PREMIUM SUPER_PREMIUM"`
	PropertyFilter  integration.FeedPropertyFilter `json:"property_filter"`
}

type UpdateIntegrationRequest struct {
	ContactName     *string                        `json:"contact_name"`
	ContactEmail    *string                        `json:"contact_email"`
	ContactPhone    *string                        `json:"contact_phone"`
	SyncFrequency   *string                        `json:"sync_frequency"`
	PublicationType *string                        `json:"publication_type"`
	PropertyFilter  *integration.FeedPropertyFilter `json:"property_filter"`
	Status          *integration.IntegrationStatus  `json:"status"`
}

func (h *IntegrationHandler) Create(c *gin.Context) {
	var req CreateIntegrationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := context.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	integ, err := h.service.Create(
		c.Request.Context(),
		tenantID,
		req.Portal,
		req.ContactName,
		req.ContactEmail,
		req.ContactPhone,
		req.SyncFrequency,
		req.PublicationType,
		req.PropertyFilter,
	)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Integration created successfully", integ)
}

func (h *IntegrationHandler) List(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		accountID, accountErr := context.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	integrations, err := h.service.ListByTenant(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Integrations retrieved successfully", integrations)
}

func (h *IntegrationHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	integ, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, "Integration not found")
		return
	}
	response.Success(c, "Integration retrieved successfully", integ)
}

func (h *IntegrationHandler) Update(c *gin.Context) {
	id := c.Param("id")
	var req UpdateIntegrationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	integ, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, "Integration not found")
		return
	}

	if req.ContactName != nil {
		integ.ContactName = *req.ContactName
	}
	if req.ContactEmail != nil {
		integ.ContactEmail = *req.ContactEmail
	}
	if req.ContactPhone != nil {
		integ.ContactPhone = *req.ContactPhone
	}
	if req.SyncFrequency != nil {
		integ.SyncFrequency = *req.SyncFrequency
	}
	if req.PublicationType != nil {
		integ.PublicationType = *req.PublicationType
	}
	if req.PropertyFilter != nil {
		integ.PropertyFilter = *req.PropertyFilter
	}
	if req.Status != nil {
		integ.Status = *req.Status
		if *req.Status == integration.IntegrationActive {
			integ.ConsecutiveFails = 0
			integ.ErrorMessage = ""
		}
	}

	if err := h.service.Update(c.Request.Context(), integ); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Integration updated successfully", integ)
}

func (h *IntegrationHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	if err := h.service.Delete(c.Request.Context(), id); err != nil {
		response.NotFound(c, "Integration not found")
		return
	}
	response.Success(c, "Integration deleted successfully", nil)
}
