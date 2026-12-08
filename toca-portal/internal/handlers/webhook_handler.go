package handlers

import (
	"errors"
	"io"
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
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
// @Description  Public endpoint that receives lead webhooks from configured portals. Authentication is provider-specific (Grupo OLX uses Authorization: Basic; legacy integrations may use X-Hub-Signature).
// @Tags         portals
// @Accept       json
// @Produce      json
// @Param        integrationID    path      string  true  "Integration ID"
// @Param        Authorization    header    string  false "Provider authentication (for example Basic base64(user:secret))"
// @Param        X-Hub-Signature  header    string  false "Legacy HMAC signature of the request body (sha256=<hex>)"
// @Success      201              {object}  response.Response
// @Failure      400              {object}  response.Response
// @Failure      401              {object}  response.Response
// @Failure      403              {object}  response.Response
// @Failure      404              {object}  response.Response
// @Failure      429              {object}  response.Response
// @Failure      500              {object}  response.Response
// @Router       /portals/webhook/{integrationID} [post]
func (h *WebhookHandler) ReceiveLead(c *gin.Context) {
	integrationID := c.Param("integrationID")
	if integrationID == "" {
		response.ValidationError(c, "missing integration ID")
		return
	}

	// Bound raw body size before HMAC validation / unmarshaling.
	const maxWebhookBodyBytes = 1 << 20 // 1 MiB
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxWebhookBodyBytes)
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			response.Error(c, http.StatusRequestEntityTooLarge, "webhook payload exceeds maximum allowed size")
			return
		}
		response.ValidationError(c, "failed to read request body")
		return
	}

	// Providers may use different documented schemes. Grupo OLX sends
	// Authorization: Basic; legacy integrations may still use X-Hub-Signature.
	signature := c.GetHeader("X-Hub-Signature")
	authorization := c.GetHeader("Authorization")

	portalLead, err := h.webhookService.ProcessWebhookWithHeaders(c.Request.Context(), integrationID, body, signature, authorization)
	if err != nil {
		// O detalhe (incluindo erro de driver/banco) fica no log do servidor;
		// o chamador anônimo recebe sempre uma mensagem genérica.
		log.Printf("[WebhookHandler] Error processing webhook (integration=%s): %v", integrationID, err)
		switch {
		case errors.Is(err, service.ErrSignatureRequired), errors.Is(err, service.ErrSignatureInvalid):
			response.Unauthorized(c, "missing or invalid webhook signature")
		case errors.Is(err, service.ErrWebhookSecretMissing):
			response.InternalServerError(c, "webhook is not configured for this integration")
		case errors.Is(err, integration.ErrNotFound):
			response.NotFound(c, "integration not found")
		case errors.Is(err, service.ErrIntegrationInactive):
			response.Forbidden(c, "integration is not active")
		case errors.Is(err, service.ErrWebhookRateLimited):
			c.Header("Retry-After", "60")
			response.Error(c, http.StatusTooManyRequests, "rate limit exceeded for this integration")
		case errors.Is(err, service.ErrInvalidPayload):
			response.ValidationError(c, "invalid lead payload")
		case errors.Is(err, service.ErrCRMUpstreamFailed):
			response.Error(c, http.StatusBadGateway, "upstream crm service unavailable")
		default:
			response.InternalServerError(c, "failed to process webhook")
		}
		return
	}

	response.Created(c, "Lead received successfully", gin.H{
		"portal_lead_id": portalLead.ID,
		"status":         portalLead.Status,
		"crm_lead_id":    portalLead.CRMLeadID,
	})
}
