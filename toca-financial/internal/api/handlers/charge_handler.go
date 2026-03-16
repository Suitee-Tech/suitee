package handlers

import (
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// Force usage of charge package for Swagger
var _ = charge.Charge{}

type ChargeHandler struct {
	service *service.ChargeService
}

func NewChargeHandler(service *service.ChargeService) *ChargeHandler {
	return &ChargeHandler{service: service}
}

type CreateChargeRequest struct {
	ContractID     string          `json:"contract_id" binding:"required"`
	TenantPartyID  string          `json:"tenant_party_id" binding:"required"`
	OwnerID        string          `json:"owner_id" binding:"required"`
	PropertyID     string          `json:"property_id" binding:"required"`
	Type           charge.ChargeType `json:"type" binding:"required"`
	Description    string          `json:"description" binding:"required"`
	ReferenceMonth string          `json:"reference_month" binding:"required"`
	Amount         float64         `json:"amount" binding:"required,gt=0"`
	DueDate        time.Time       `json:"due_date" binding:"required"`
}

type UpdateChargeRequest struct {
	Description    string          `json:"description"`
	Type           charge.ChargeType `json:"type"`
	Amount         float64         `json:"amount"`
	LateFee        float64         `json:"late_fee"`
	Interest       float64         `json:"interest"`
	Discount       float64         `json:"discount"`
	DueDate        *time.Time      `json:"due_date,omitempty"`
	Status         charge.Status   `json:"status"`
}

type PayChargeRequest struct {
	PaymentMethod string  `json:"payment_method" binding:"required"`
	PaidAmount    float64 `json:"paid_amount" binding:"required,gt=0"`
}

// Create godoc
// @Summary      Create charge
// @Description  Create a new charge
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body handlers.CreateChargeRequest true "Create Charge Request"
// @Success      201  {object}  response.Response{data=charge.Charge}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /charges [post]
func (h *ChargeHandler) Create(c *gin.Context) {
	var req CreateChargeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	ch, err := h.service.Create(c.Request.Context(), req.ContractID, req.TenantPartyID, req.OwnerID, req.PropertyID, tenantID, req.Type, req.Description, req.ReferenceMonth, req.Amount, req.DueDate)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Charge created successfully", ch)
}

// List godoc
// @Summary      List charges
// @Description  List charges with pagination and filters
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        contract_id query string false "Contract ID"
// @Param        status query string false "Status"
// @Param        reference_month query string false "Reference Month"
// @Param        limit query int false "Limit"
// @Param        offset query int false "Offset"
// @Success      200  {object}  response.Response{data=[]charge.Charge}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /charges [get]
func (h *ChargeHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	contractID := c.Query("contract_id")
	status := c.Query("status")
	referenceMonth := c.Query("reference_month")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	charges, total, err := h.service.List(c.Request.Context(), tenantID, contractID, status, referenceMonth, limit, offset)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Charges retrieved successfully", charges, page, int(limit), total)
}

// GetByID godoc
// @Summary      Get charge by ID
// @Description  Get a charge by its ID
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Charge ID"
// @Success      200  {object}  response.Response{data=charge.Charge}
// @Failure      404  {object}  response.Response
// @Router       /charges/{id} [get]
func (h *ChargeHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	ch, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		response.NotFound(c, err.Error())
		return
	}
	response.Success(c, "Charge retrieved successfully", ch)
}

// Update godoc
// @Summary      Update charge
// @Description  Update an existing charge
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Charge ID"
// @Param        request body handlers.UpdateChargeRequest true "Update Charge Request"
// @Success      200  {object}  response.Response{data=charge.Charge}
// @Failure      400  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /charges/{id} [put]
func (h *ChargeHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateChargeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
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

	if req.Description != "" {
		existing.Description = req.Description
	}
	if req.Type != "" {
		existing.Type = req.Type
	}
	if req.Amount > 0 {
		existing.Amount = req.Amount
	}
	existing.LateFee = req.LateFee
	existing.Interest = req.Interest
	existing.Discount = req.Discount
	if req.DueDate != nil {
		existing.DueDate = *req.DueDate
	}
	if req.Status != "" {
		existing.Status = req.Status
	}
	existing.CalculateTotal()

	if err := h.service.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Charge updated successfully", existing)
}

// Pay godoc
// @Summary      Pay charge
// @Description  Mark a charge as paid
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Charge ID"
// @Param        request body handlers.PayChargeRequest true "Pay Charge Request"
// @Success      200  {object}  response.Response{data=charge.Charge}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /charges/{id}/pay [post]
func (h *ChargeHandler) Pay(c *gin.Context) {
	id := c.Param("id")

	var req PayChargeRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	ch, err := h.service.MarkPaid(c.Request.Context(), id, req.PaymentMethod, req.PaidAmount)
	if err != nil {
		if err.Error() == "charge not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "charge already paid" || err.Error() == "cannot pay cancelled charge" {
			response.ValidationError(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Charge paid successfully", ch)
}

// ListOverdue godoc
// @Summary      List overdue charges
// @Description  List all overdue charges
// @Tags         charges
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=[]charge.Charge}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /charges/overdue [get]
func (h *ChargeHandler) ListOverdue(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	charges, err := h.service.ListOverdue(c.Request.Context(), tenantID)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Overdue charges retrieved successfully", charges)
}
