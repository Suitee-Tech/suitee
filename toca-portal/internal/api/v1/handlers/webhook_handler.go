package handlers

import (
	"io"
	"log"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-portal/internal/service"
)

type WebhookHandler struct {
	webhookService *service.WebhookService
}

func NewWebhookHandler(webhookService *service.WebhookService) *WebhookHandler {
	return &WebhookHandler{webhookService: webhookService}
}

// ReceiveLead handles incoming lead webhooks from portals (public route, HMAC auth)
func (h *WebhookHandler) ReceiveLead(c *gin.Context) {
	integrationID := c.Param("integrationID")
	if integrationID == "" {
		response.ValidationError(c, "missing integration ID")
		return
	}

	// Read raw body for HMAC validation
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		response.ValidationError(c, "failed to read request body")
		return
	}

	// Get HMAC signature from header
	signature := c.GetHeader("X-Hub-Signature")

	portalLead, err := h.webhookService.ProcessWebhook(c.Request.Context(), integrationID, body, signature)
	if err != nil {
		log.Printf("[WebhookHandler] Error processing webhook: %v", err)
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "Lead received successfully", gin.H{
		"portal_lead_id": portalLead.ID,
		"status":         portalLead.Status,
		"crm_lead_id":    portalLead.CRMLeadID,
	})
}
