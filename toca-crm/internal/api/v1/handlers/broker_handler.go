package handlers

import (
	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-crm/internal/api/v1/dto"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
)

type BrokerHandler struct {
	repo broker.Repository
}

func NewBrokerHandler(repo broker.Repository) *BrokerHandler {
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
	Specialties    []string `json:"specialties,omitempty"`
	Regions        []string `json:"regions,omitempty"`
	Weight         *float64 `json:"weight,omitempty"`
	IsPriority     *bool    `json:"is_priority,omitempty"`
	Paused         *bool    `json:"paused,omitempty"`
	BusinessHours  *broker.BusinessHours `json:"business_hours,omitempty"`
}

type UpdateBrokerRequest struct {
	Name           *string `json:"name,omitempty"`
	Role           *string `json:"role,omitempty"`
	Email          *string `json:"email,omitempty"`
	Avatar         *string `json:"avatar,omitempty"`
	Active         *bool   `json:"active,omitempty"`
	MaxActiveLeads *int    `json:"max_active_leads,omitempty"`
	Specialties    []string `json:"specialties,omitempty"`
	Regions        []string `json:"regions,omitempty"`
	Weight         *float64 `json:"weight,omitempty"`
	IsPriority     *bool    `json:"is_priority,omitempty"`
	Paused         *bool    `json:"paused,omitempty"`
	BusinessHours  *broker.BusinessHours `json:"business_hours,omitempty"`
}

type UpdateMyQualificationRequest struct {
	Specialties   []string `json:"specialties,omitempty"`
	Regions       []string `json:"regions,omitempty"`
	BusinessHours *broker.BusinessHours `json:"business_hours,omitempty"`
}

func (h *BrokerHandler) Create(c *gin.Context) {
	var req CreateBrokerRequest
	if !validation.BindJSON(c, &req) {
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
	if req.Specialties != nil {
		b.Specialties = req.Specialties
	}
	if req.Regions != nil {
		b.Regions = req.Regions
	}
	if req.Weight != nil {
		b.Weight = *req.Weight
	}
	if req.IsPriority != nil {
		b.IsPriority = *req.IsPriority
	}
	if req.Paused != nil {
		b.Paused = *req.Paused
	}
	if req.BusinessHours != nil {
		b.BusinessHours = req.BusinessHours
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
		if isNotImplemented(err) {
			response.Success(c, "Brokers retrieved successfully", []dto.BrokerResponse{})
			return
		}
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

	var req UpdateBrokerRequest
	if !validation.BindJSON(c, &req) {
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

	changed := false

	if req.Name != nil {
		existing.Name = *req.Name
		changed = true
	}
	if req.Role != nil {
		existing.Role = *req.Role
		changed = true
	}
	if req.Email != nil {
		existing.Email = *req.Email
		changed = true
	}
	if req.Avatar != nil {
		existing.Avatar = *req.Avatar
		changed = true
	}
	if req.Active != nil {
		existing.Active = *req.Active
		changed = true
	}
	if req.MaxActiveLeads != nil {
		existing.MaxActiveLeads = *req.MaxActiveLeads
		changed = true
	}
	if req.Specialties != nil {
		existing.Specialties = req.Specialties
		changed = true
	}
	if req.Regions != nil {
		existing.Regions = req.Regions
		changed = true
	}
	if req.Weight != nil {
		existing.Weight = *req.Weight
		changed = true
	}
	if req.IsPriority != nil {
		existing.IsPriority = *req.IsPriority
		changed = true
	}
	if req.Paused != nil {
		existing.Paused = *req.Paused
		changed = true
	}
	if req.BusinessHours != nil {
		existing.BusinessHours = req.BusinessHours
		changed = true
	}

	if !changed {
		response.ValidationError(c, "no fields to update")
		return
	}

	if err := h.repo.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Broker updated successfully", dto.MapBrokerToDTO(existing))
}

func (h *BrokerHandler) UpdateMyQualification(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil || tenantID == "" {
		accountID, accountErr := pkgcontext.GetAccountID(c.Request.Context())
		if accountErr != nil {
			response.Forbidden(c, "user context required")
			return
		}
		tenantID = accountID
	}

	accountID, err := pkgcontext.GetAccountID(c.Request.Context())
	if err != nil || accountID == "" {
		response.Forbidden(c, "user context required")
		return
	}

	var req UpdateMyQualificationRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	existing, err := h.repo.GetByID(c.Request.Context(), accountID)
	if err != nil || existing == nil {
		response.NotFound(c, "broker not found")
		return
	}
	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	changed := false
	if req.Specialties != nil {
		existing.Specialties = req.Specialties
		changed = true
	}
	if req.Regions != nil {
		existing.Regions = req.Regions
		changed = true
	}
	if req.BusinessHours != nil {
		existing.BusinessHours = req.BusinessHours
		changed = true
	}
	if !changed {
		response.ValidationError(c, "no fields to update")
		return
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
