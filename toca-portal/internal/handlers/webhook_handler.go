package handlers

import (
	"io"
	"log"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	service "github.com/oginoino/toca/toca-portal/internal/services"
)

type WebhookHandler struct {
	webhookService *service.WebhookService
}

func NewWebhookHandler(webhookService *service.WebhookService) *WebhookHandler {
	return &WebhookHandler{webhookService: webhookService}
}

// ReceiveLead godoc
// @Summary      Receive portal lead webhook
// @Description  Public endpoint that receives lead webhooks from portals (ZAP, OLX, VivaReal). Validated via HMAC signature in X-Hub-Signature header.
// @Tags         portals
// @Accept       json
// @Produce      json
// @Param        integrationID    path      string  true  "Integration ID"
// @Param        X-Hub-Signature  header    string  true  "HMAC signature of the request body"
// @Success      201              {object}  response.Response
// @Failure      400              {object}  response.Response
// @Failure      500              {object}  response.Response
// @Router       /portals/webhook/{integrationID} [post]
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
