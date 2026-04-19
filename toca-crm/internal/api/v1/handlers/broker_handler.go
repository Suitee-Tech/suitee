package handlers

import (
	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/dto"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"github.com/oginoino/toca/toca-crm/internal/repository/mongodb"
)

type BrokerHandler struct {
	repo *mongodb.BrokerRepository
}

func NewBrokerHandler(repo *mongodb.BrokerRepository) *BrokerHandler {
	return &BrokerHandler{repo: repo}
}

type CreateBrokerRequest struct {
	ID             string `json:"id,omitempty"`
	Name           string `json:"name" binding:"required"`
	Role           string `json:"role" binding:"required"`
	Email          string `json:"email,omitempty"`
	Avatar         string `json:"avatar,omitempty"`
	Active         *bool  `json:"active,omitempty"`
	MaxActiveLeads *int   `json:"max_active_leads,omitempty"`
}

func (h *BrokerHandler) Create(c *gin.Context) {
	var req CreateBrokerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	b := broker.New(req.Name, req.Role, req.Email, tenantID)
	if req.ID != "" {
		b.ID = req.ID
	}
	b.Avatar = req.Avatar
	if req.Active != nil {
		b.Active = *req.Active
	}
	if req.MaxActiveLeads != nil {
		b.MaxActiveLeads = *req.MaxActiveLeads
	}

	if err := h.repo.Create(c.Request.Context(), b); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Broker created successfully", dto.MapBrokerToDTO(b))
}

func (h *BrokerHandler) List(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	brokers, err := h.repo.List(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Brokers retrieved successfully", dto.MapBrokersToDTO(brokers))
}

func (h *BrokerHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	b, err := h.repo.GetByID(c.Request.Context(), id)
	if err != nil || b == nil {
		response.NotFound(c, "broker not found")
		return
	}
	response.Success(c, "Broker retrieved successfully", dto.MapBrokerToDTO(b))
}

func (h *BrokerHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req CreateBrokerRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	existing, err := h.repo.GetByID(c.Request.Context(), id)
	if err != nil || existing == nil {
		response.NotFound(c, "broker not found")
		return
	}

	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	if req.Name != "" {
		existing.Name = req.Name
	}
	if req.Role != "" {
		existing.Role = req.Role
	}
	if req.Email != "" {
		existing.Email = req.Email
	}
	if req.Avatar != "" {
		existing.Avatar = req.Avatar
	}
	if req.Active != nil {
		existing.Active = *req.Active
	}
	if req.MaxActiveLeads != nil {
		existing.MaxActiveLeads = *req.MaxActiveLeads
	}

	if err := h.repo.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Broker updated successfully", dto.MapBrokerToDTO(existing))
}

func (h *BrokerHandler) GetPerformance(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	b, err := h.repo.GetByID(c.Request.Context(), id)
	if err != nil || b == nil {
		response.NotFound(c, "broker not found")
		return
	}
	if b.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	perf, err := h.repo.GetPerformance(c.Request.Context(), id, tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Broker performance retrieved successfully", perf)
}

func (h *BrokerHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if err := h.repo.Delete(c.Request.Context(), id, tenantID); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Broker deleted successfully", nil)
}
