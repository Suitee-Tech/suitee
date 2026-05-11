package handlers

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-signature/internal/clicksign"
	"github.com/oginoino/toca/toca-signature/internal/domain/credential"
	"github.com/oginoino/toca/toca-signature/internal/service"
)

// WebhookHandler is the public endpoint Clicksign POSTs to. It performs three
// gates before invoking the WebhookService:
//   1. Source IP allowlist (configurable, empty = disabled — useful for ngrok in dev).
//   2. HMAC SHA256 of the raw body against the webhook secret.
//   3. JSON parse — malformed bodies get 400 (Clicksign won't retry on 4xx).
//
// Everything from there returns 200, even if internal processing failed: a
// 5xx would push Clicksign to retry, and we already persist the raw body for
// later replay.
type WebhookHandler struct {
	svc        *service.WebhookService
	creds      credential.CredentialProvider
	allowedIPs []string
}

func NewWebhookHandler(svc *service.WebhookService, creds credential.CredentialProvider, allowedIPs []string) *WebhookHandler {
	return &WebhookHandler{svc: svc, creds: creds, allowedIPs: trimAll(allowedIPs)}
}

func (h *WebhookHandler) Receive(c *gin.Context) {
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		response.ValidationError(c, "failed to read body")
		return
	}

	// Log toda chegada antes de qualquer gate. Sem isso, quando Clicksign não
	// atinge o handler (URL errada no painel, IP allowlist, gateway), o
	// silêncio nos logs é indistinguível de webhook nunca enviado.
	log.Printf("clicksign webhook received ip=%s bytes=%d hmac_present=%t delivery_id=%q xff=%q",
		c.ClientIP(), len(body), c.GetHeader("Content-Hmac") != "",
		c.GetHeader("X-Delivery-Id"), c.GetHeader("X-Forwarded-For"))

	if !h.ipAllowed(c.ClientIP()) {
		log.Printf("clicksign webhook rejected: ip %s not in allowlist (allowed=%v)",
			c.ClientIP(), h.allowedIPs)
		response.Forbidden(c, "source ip not allowed")
		return
	}

	cred, err := h.creds.Get(c.Request.Context(), "")
	if err != nil {
		// Misconfiguration — fail loudly.
		log.Printf("clicksign webhook: credential lookup failed: %v", err)
		response.InternalServerError(c, "webhook secret unavailable")
		return
	}
	if err := clicksign.VerifyHMAC(body, c.GetHeader("Content-Hmac"), cred.WebhookSecret); err != nil {
		log.Printf("clicksign webhook hmac rejected: %v (ip=%s)", err, c.ClientIP())
		response.Unauthorized(c, "invalid signature")
		return
	}

	var payload clicksign.WebhookPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		log.Printf("clicksign webhook body parse failed: %v", err)
		response.ValidationError(c, "invalid payload")
		return
	}

	deliveryID := c.GetHeader("X-Delivery-Id")
	sigHeader := c.GetHeader("Content-Hmac")
	if err := h.svc.Process(c.Request.Context(), payload, body, deliveryID, c.ClientIP(), sigHeader); err != nil {
		// Log but ack with 200 so Clicksign doesn't retry — the row is in
		// signature.webhook_events with process_error populated for replay.
		log.Printf("clicksign webhook process error (envelope=%s event=%s): %v",
			payloadEnvelopeID(payload), payload.Event.Name, err)
	}
	c.Status(http.StatusOK)
}

func (h *WebhookHandler) ipAllowed(ip string) bool {
	if len(h.allowedIPs) == 0 {
		return true
	}
	for _, allowed := range h.allowedIPs {
		if allowed == ip {
			return true
		}
	}
	return false
}

func payloadEnvelopeID(p clicksign.WebhookPayload) string {
	if p.Envelope != nil {
		return p.Envelope.ID
	}
	return "unknown"
}

func trimAll(ss []string) []string {
	out := make([]string, 0, len(ss))
	for _, s := range ss {
		if t := strings.TrimSpace(s); t != "" {
			out = append(out, t)
		}
	}
	return out
}
