package handlers

import (
	"crypto/subtle"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// AbacateWebhookHandler is the public endpoint Abacate Pay POSTs to. Each
// delivery is gated by: an optional source-IP allowlist, an optional shared
// secret in the ?webhookSecret query param, and a mandatory HMAC-SHA256
// signature. The raw body is captured before parsing so the signature stays
// verifiable.
type AbacateWebhookHandler struct {
	svc        *service.AbacateWebhookService
	secret     string
	allowedIPs []abacateAllowedIP
}

type abacateAllowedIP struct {
	ip      net.IP
	network *net.IPNet
}

func NewAbacateWebhookHandler(svc *service.AbacateWebhookService, secret, allowedIPsCSV string) *AbacateWebhookHandler {
	return &AbacateWebhookHandler{
		svc:        svc,
		secret:     strings.TrimSpace(secret),
		allowedIPs: parseAbacateAllowedIPs(allowedIPsCSV),
	}
}

// Receive godoc
// @Summary      Receive Abacate Pay webhook
// @Description  Public webhook receiver for Abacate Pay v2 events. Gated by the optional ?webhookSecret query param and the mandatory X-Webhook-Signature HMAC header.
// @Tags         webhooks
// @Accept       json
// @Produce      json
// @Success      200
// @Failure      401  {object}  response.Response
// @Failure      403  {object}  response.Response
// @Router       /webhooks/abacatepay [post]
func (h *AbacateWebhookHandler) Receive(c *gin.Context) {
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		response.ValidationError(c, "failed to read body")
		return
	}

	if !h.ipAllowed(c.ClientIP()) {
		slog.Warn("abacate webhook rejected: source ip not allowed", "ip", c.ClientIP())
		response.Forbidden(c, "source ip not allowed")
		return
	}

	if h.secret != "" &&
		subtle.ConstantTimeCompare([]byte(h.secret), []byte(c.Query("webhookSecret"))) != 1 {
		slog.Warn("abacate webhook rejected: invalid webhook secret", "ip", c.ClientIP())
		response.Unauthorized(c, "invalid webhook secret")
		return
	}

	signature := c.GetHeader("X-Webhook-Signature")
	if !abacate.VerifyWebhookSignature(body, signature) {
		slog.Warn("abacate webhook rejected: invalid signature", "ip", c.ClientIP())
		response.Unauthorized(c, "invalid signature")
		return
	}

	err = h.svc.Process(c.Request.Context(), body, signature, c.ClientIP())
	switch {
	case err == nil, errors.Is(err, service.ErrWebhookDuplicate):
		c.Status(http.StatusOK)
	case errors.Is(err, service.ErrWebhookStorage):
		// Persistence failed — return 5xx so Abacate Pay retries the delivery.
		slog.Error("abacate webhook storage error", "error", err)
		response.InternalServerError(c, "failed to store webhook")
	default:
		// Dispatch failed, but the delivery is persisted with process_error for
		// replay — ack with 200 so Abacate Pay does not retry indefinitely.
		slog.Error("abacate webhook processed with dispatch error", "error", err)
		c.Status(http.StatusOK)
	}
}

func (h *AbacateWebhookHandler) ipAllowed(ip string) bool {
	if len(h.allowedIPs) == 0 {
		return true
	}
	parsed := net.ParseIP(ip)
	if parsed == nil {
		return false
	}
	for _, entry := range h.allowedIPs {
		if entry.network != nil && entry.network.Contains(parsed) {
			return true
		}
		if entry.ip != nil && entry.ip.Equal(parsed) {
			return true
		}
	}
	return false
}

// parseAbacateAllowedIPs parses a comma-separated list of IPs / CIDR ranges.
// An empty string disables the IP check.
func parseAbacateAllowedIPs(csv string) []abacateAllowedIP {
	var out []abacateAllowedIP
	for _, raw := range strings.Split(csv, ",") {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if strings.Contains(raw, "/") {
			if _, network, err := net.ParseCIDR(raw); err == nil {
				out = append(out, abacateAllowedIP{network: network})
			}
			continue
		}
		if ip := net.ParseIP(raw); ip != nil {
			out = append(out, abacateAllowedIP{ip: ip})
		}
	}
	return out
}
