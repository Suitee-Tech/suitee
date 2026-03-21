package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type InvoiceHandler struct {
	service *service.InvoiceService
}

func NewInvoiceHandler(service *service.InvoiceService) *InvoiceHandler {
	return &InvoiceHandler{service: service}
}

// List godoc
// @Summary      List invoices
// @Description  List invoices with optional status filter
// @Tags         invoices
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        status query string false "Status"
// @Param        reference_id query string false "Reference ID"
// @Success      200  {object}  response.Response{data=[]invoice.Invoice}
// @Failure      403  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /invoices [get]
func (h *InvoiceHandler) List(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	var status *invoice.Status
	if s := c.Query("status"); s != "" {
		st := invoice.Status(s)
		status = &st
	}
	
	refID := c.Query("reference_id")
	var refIDPtr *string
	if refID != "" {
		refIDPtr = &refID
	}

	invoices, err := h.service.List(c.Request.Context(), tenantID, status, refIDPtr)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Invoices retrieved successfully", invoices)
}

// GetByID godoc
// @Summary      Get invoice by ID
// @Description  Get an invoice by its ID
// @Tags         invoices
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Invoice ID"
// @Success      200  {object}  response.Response{data=invoice.Invoice}
// @Failure      404  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /invoices/{id} [get]
func (h *InvoiceHandler) GetByID(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	inv, err := h.service.GetByID(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "invoice not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "unauthorized" {
			response.Forbidden(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Invoice retrieved successfully", inv)
}

// Pay godoc
// @Summary      Pay invoice
// @Description  Mark an invoice as paid
// @Tags         invoices
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Invoice ID"
// @Success      200  {object}  response.Response{data=invoice.Invoice}
// @Failure      400  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /invoices/{id}/pay [post]
func (h *InvoiceHandler) Pay(c *gin.Context) {
	id := c.Param("id")
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	inv, err := h.service.Pay(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "invoice not found" {
			response.NotFound(c, err.Error())
		} else if err.Error() == "invoice already paid" || err.Error() == "cannot pay cancelled invoice" {
			response.ValidationError(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Invoice paid successfully", inv)
}
