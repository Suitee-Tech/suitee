package handlers

import (
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-ops/internal/domain/inspection"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

type InspectionHandler struct {
	service *service.InspectionService
}

func NewInspectionHandler(svc *service.InspectionService) *InspectionHandler {
	return &InspectionHandler{service: svc}
}

type CreateInspectionRequest struct {
	PropertyID    string               `json:"property_id" binding:"required"`
	ContractID    string               `json:"contract_id"`
	Type          string               `json:"type" binding:"required"`
	ScheduledDate time.Time            `json:"scheduled_date" binding:"required"`
	InspectorID   string               `json:"inspector_id" binding:"required"`
	InspectorName string               `json:"inspector_name" binding:"required"`
	Notes         string               `json:"notes"`
	Findings      []inspection.Finding `json:"findings"`
}

type UpdateInspectionRequest struct {
	Type          string               `json:"type"`
	ScheduledDate *time.Time           `json:"scheduled_date"`
	CompletedDate *time.Time           `json:"completed_date"`
	InspectorID   string               `json:"inspector_id"`
	InspectorName string               `json:"inspector_name"`
	Status        string               `json:"status"`
	Notes         string               `json:"notes"`
	Findings      []inspection.Finding `json:"findings"`
}

func (h *InspectionHandler) Create(c *gin.Context) {
	var req CreateInspectionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	insp := inspection.New(
		req.PropertyID, req.ContractID, req.Type,
		req.InspectorID, req.InspectorName, tenantID,
		req.ScheduledDate,
	)
	insp.Notes = req.Notes
	if req.Findings != nil {
		insp.Findings = req.Findings
	}

	if err := h.service.Create(c.Request.Context(), insp); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Inspection created successfully", insp)
}

func (h *InspectionHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	insp, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	response.Success(c, "Inspection retrieved successfully", insp)
}

func (h *InspectionHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateInspectionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	existing, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}

	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	if req.Type != "" {
		existing.Type = req.Type
	}
	if req.ScheduledDate != nil {
		existing.ScheduledDate = *req.ScheduledDate
	}
	if req.CompletedDate != nil {
		existing.CompletedDate = req.CompletedDate
	}
	if req.InspectorID != "" {
		existing.InspectorID = req.InspectorID
	}
	if req.InspectorName != "" {
		existing.InspectorName = req.InspectorName
	}
	if req.Status != "" {
		existing.Status = req.Status
	}
	if req.Notes != "" {
		existing.Notes = req.Notes
	}
	if req.Findings != nil {
		existing.Findings = req.Findings
	}

	if err := h.service.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Inspection updated successfully", existing)
}

func (h *InspectionHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	existing, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}

	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	if err := h.service.Delete(c.Request.Context(), id); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Inspection deleted successfully", nil)
}

func (h *InspectionHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	propertyID := c.Query("property_id")
	status := c.Query("status")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	inspections, total, err := h.service.List(c.Request.Context(), tenantID, propertyID, status, limit, offset)
	if err != nil {
		if isNotImplemented(err) {
			page := int((offset / limit) + 1)
			response.Paginated(c, "Inspections retrieved successfully", []*inspection.Inspection{}, page, int(limit), 0)
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Inspections retrieved successfully", inspections, page, int(limit), total)
}
