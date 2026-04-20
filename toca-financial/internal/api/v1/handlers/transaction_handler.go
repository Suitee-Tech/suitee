package handlers

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type TransactionHandler struct {
	service *service.TransactionService
}

func NewTransactionHandler(svc *service.TransactionService) *TransactionHandler {
	return &TransactionHandler{service: svc}
}

type CreateTransactionRequest struct {
	ContractID            string             `json:"contract_id"`
	Type                  transaction.Type   `json:"type" binding:"required"`
	Description           string             `json:"description" binding:"required"`
	Value                 float64            `json:"value"`
	Date                  time.Time          `json:"date" binding:"required"`
	Status                transaction.Status `json:"status"`
	DueDate               *time.Time         `json:"due_date,omitempty"`
	PaymentDate           *time.Time         `json:"payment_date,omitempty"`
	PaymentMethod         string             `json:"payment_method,omitempty"`
	Category              string             `json:"category,omitempty"`
	Month                 string             `json:"month,omitempty"`
	GrossValue            *float64           `json:"gross_value,omitempty"`
	AdminFee              *float64           `json:"admin_fee,omitempty"`
	MaintenanceDeductions *float64           `json:"maintenance_deductions,omitempty"`
	UtilityDeductions     *float64           `json:"utility_deductions,omitempty"`
}

type UpdateTransactionRequest struct {
	Type                  transaction.Type   `json:"type"`
	Description           string             `json:"description"`
	Value                 float64            `json:"value"`
	Date                  *time.Time         `json:"date,omitempty"`
	Status                transaction.Status `json:"status"`
	DueDate               *time.Time         `json:"due_date,omitempty"`
	PaymentDate           *time.Time         `json:"payment_date,omitempty"`
	PaymentMethod         string             `json:"payment_method,omitempty"`
	Category              string             `json:"category,omitempty"`
	Month                 string             `json:"month,omitempty"`
	GrossValue            *float64           `json:"gross_value,omitempty"`
	AdminFee              *float64           `json:"admin_fee,omitempty"`
	MaintenanceDeductions *float64           `json:"maintenance_deductions,omitempty"`
	UtilityDeductions     *float64           `json:"utility_deductions,omitempty"`
}

func (h *TransactionHandler) Create(c *gin.Context) {
	var req CreateTransactionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	t := transaction.New(req.ContractID, req.Type, req.Description, req.Value, req.Date, tenantID)
	if req.Status != "" {
		t.Status = req.Status
	}
	t.DueDate = req.DueDate
	t.PaymentDate = req.PaymentDate
	t.PaymentMethod = req.PaymentMethod
	t.Category = req.Category
	t.Month = req.Month
	t.GrossValue = req.GrossValue
	t.AdminFee = req.AdminFee
	t.MaintenanceDeductions = req.MaintenanceDeductions
	t.UtilityDeductions = req.UtilityDeductions

	if err := h.service.Create(c.Request.Context(), t); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Transaction created successfully", t)
}

func (h *TransactionHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	t, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}
	response.Success(c, "Transaction retrieved successfully", t)
}

func (h *TransactionHandler) Update(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var req UpdateTransactionRequest
	if !validation.BindJSON(c, &req) {
		return
	}

	existing, err := h.service.GetByID(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		return
	}

	if existing.TenantID != tenantID {
		response.Forbidden(c, "access denied")
		return
	}

	if req.Type != "" {
		existing.Type = req.Type
	}
	if req.Description != "" {
		existing.Description = req.Description
	}
	if req.Value > 0 {
		existing.Value = req.Value
	}
	if req.Date != nil {
		existing.Date = *req.Date
	}
	if req.Status != "" {
		existing.Status = req.Status
	}
	existing.DueDate = req.DueDate
	existing.PaymentDate = req.PaymentDate
	if req.PaymentMethod != "" {
		existing.PaymentMethod = req.PaymentMethod
	}
	if req.Category != "" {
		existing.Category = req.Category
	}
	if req.Month != "" {
		existing.Month = req.Month
	}
	existing.GrossValue = req.GrossValue
	existing.AdminFee = req.AdminFee
	existing.MaintenanceDeductions = req.MaintenanceDeductions
	existing.UtilityDeductions = req.UtilityDeductions

	if err := h.service.Update(c.Request.Context(), existing); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Transaction updated successfully", existing)
}

func (h *TransactionHandler) Delete(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	if err := h.service.Delete(c.Request.Context(), id, tenantID); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Transaction deleted successfully", nil)
}

func (h *TransactionHandler) List(c *gin.Context) {
	limit, _ := strconv.ParseInt(c.DefaultQuery("limit", "50"), 10, 64)
	offset, _ := strconv.ParseInt(c.DefaultQuery("offset", "0"), 10, 64)
	contractID := c.Query("contract_id")

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	transactions, total, err := h.service.List(c.Request.Context(), tenantID, contractID, limit, offset)
	if err != nil {
		if isNotImplemented(err) {
			page := int((offset / limit) + 1)
			response.Paginated(c, "Transactions retrieved successfully", []*transaction.Transaction{}, page, int(limit), 0)
			return
		}
		response.InternalServerError(c, err.Error())
		return
	}

	page := int((offset / limit) + 1)
	response.Paginated(c, "Transactions retrieved successfully", transactions, page, int(limit), total)
}
