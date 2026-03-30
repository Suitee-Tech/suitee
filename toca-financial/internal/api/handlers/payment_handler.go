package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/domain"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type PaymentHandler struct {
	service *service.PaymentService
}

func NewPaymentHandler(service *service.PaymentService) *PaymentHandler {
	return &PaymentHandler{
		service: service,
	}
}

// CreatePayment godoc
// @Summary Create a new payment
// @Description Creates a new payment via AbacatePay
// @Tags Payments
// @Accept json
// @Produce json
// @Security BearerAuth
// @Param request body domain.CreatePaymentRequest true "Payment Request"
// @Success 201 {object} response.Response{data=domain.Payment}
// @Failure 400 {object} response.Response
// @Failure 500 {object} response.Response
// @Router /payments [post]
func (h *PaymentHandler) CreatePayment(c *gin.Context) {
	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Unauthorized(c, "Missing or invalid tenant ID")
		return
	}

	var req domain.CreatePaymentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, "Invalid request body")
		return
	}

	payment, err := h.service.CreatePayment(c.Request.Context(), tenantID, req)
	if err != nil {
		response.InternalServerError(c, "Failed to create payment")
		return
	}

	response.Created(c, "Payment created", payment)
}

// GetPaymentStatus godoc
// @Summary Get payment status
// @Description Retrieves payment by ID and syncs status with gateway if pending
// @Tags Payments
// @Accept json
// @Produce json
// @Security BearerAuth
// @Param id path string true "Payment ID"
// @Success 200 {object} response.Response{data=domain.Payment}
// @Failure 404 {object} response.Response
// @Failure 500 {object} response.Response
// @Router /payments/{id} [get]
func (h *PaymentHandler) GetPaymentStatus(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		response.ValidationError(c, "Payment ID is required")
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	payment, err := h.service.GetPaymentStatus(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "payment not found" {
			response.NotFound(c, "Payment not found")
			return
		}
		response.InternalServerError(c, "Failed to get payment status")
		return
	}

	response.Success(c, "Payment retrieved", payment)
}

// CancelPayment godoc
// @Summary Cancel a payment
// @Description Cancels a pending payment via AbacatePay
// @Tags Payments
// @Accept json
// @Produce json
// @Security BearerAuth
// @Param id path string true "Payment ID"
// @Success 204
// @Failure 400 {object} response.Response
// @Failure 404 {object} response.Response
// @Failure 500 {object} response.Response
// @Router /payments/{id}/cancel [post]
func (h *PaymentHandler) CancelPayment(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		response.ValidationError(c, "Payment ID is required")
		return
	}

	tenantID, err := context.GetTenantID(c.Request.Context())
	if err != nil {
		response.Forbidden(c, "tenant context required")
		return
	}

	err = h.service.CancelPayment(c.Request.Context(), tenantID, id)
	if err != nil {
		if err.Error() == "payment not found" {
			response.NotFound(c, "Payment not found")
			return
		}
		if err.Error() == "only pending payments can be canceled" {
			response.ValidationError(c, err.Error())
			return
		}
		response.InternalServerError(c, "Failed to cancel payment")
		return
	}

	c.Status(http.StatusNoContent)
}

// Webhook godoc
// @Summary AbacatePay Webhook
// @Description Receives webhook events from AbacatePay
// @Tags Payments
// @Accept json
// @Produce json
// @Param payload body domain.WebhookPayload true "Webhook Payload"
// @Success 200
// @Router /webhooks/abacatepay [post]
func (h *PaymentHandler) Webhook(c *gin.Context) {
	var payload domain.WebhookPayload
	if err := c.ShouldBindJSON(&payload); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}

	err := h.service.ProcessWebhook(c.Request.Context(), payload)
	if err != nil {
		// Log the error but return 200 to acknowledge receipt (or 500 to let them retry)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to process webhook"})
		return
	}

	c.Status(http.StatusOK)
}
