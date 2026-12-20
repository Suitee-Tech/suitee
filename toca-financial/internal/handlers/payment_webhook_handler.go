package handlers

import (
	"errors"
	"io"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

// PaymentWebhookHandler recebe eventos de pagamento do gateway configurado pelo
// host e aciona ChargeService.MarkPaidIdempotent.
//
// Rota registrada no router financeiro:
//
//	POST /webhooks/payment
//
// Segurança (camadas em ordem):
//  1. Allowlist de IP (opcional) — PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS
//  2. Verificação de assinatura HMAC — PAYMENT_GATEWAY_WEBHOOK_SECRET
//  3. Correlação charge_id → tenant via ChargeService.GetByID (interno)
//
// A rota NÃO exige JWT pois chamadas vêm de servidores externos.
type PaymentWebhookHandler struct {
	Gateway       providers.PaymentGateway
	ChargeService *service.ChargeService
	AllowedIPs    []string
}

// NewPaymentWebhookHandler cria o handler. gateway pode ser nil — nesse caso
// o endpoint responde 503 (gateway não configurado).
func NewPaymentWebhookHandler(gw providers.PaymentGateway, svc *service.ChargeService, allowedIPs []string) *PaymentWebhookHandler {
	return &PaymentWebhookHandler{
		Gateway:       gw,
		ChargeService: svc,
		AllowedIPs:    allowedIPs,
	}
}

// Handle godoc
//
// @Summary     Webhook de Pagamento do Gateway
// @Description Recebe eventos de pagamento do gateway configurado pelo host.
//
//	Suporta Asaas, Stripe, AbacatePay e qualquer gateway genérico.
//	Verificação de assinatura HMAC-SHA256 e allowlist de IP são aplicadas.
//	Payload normalizado internamente; a cobrança é baixada automaticamente
//	quando event_type == "payment.confirmed".
//
// @Tags        webhooks
// @Accept      json
// @Produce     json
// @Param       X-Gateway-Signature header string false "Assinatura HMAC-SHA256 do body (nome pode variar por gateway)"
// @Param       Stripe-Signature    header string false "Header de assinatura Stripe (apenas para provider=stripe)"
// @Param       asaas-access-token  header string false "Token de autenticidade Asaas (apenas para provider=asaas)"
// @Param       X-Webhook-Signature header string false "Header AbacatePay (apenas para provider=abacatepay)"
// @Param       body body providers.GatewayWebhookEvent true "Payload do evento (formato varia por gateway)"
// @Success     200 {object} response.SuccessResponse "Evento processado com sucesso"
// @Success     202 {object} response.SuccessResponse "Evento reconhecido mas ignorado (tipo não acionável)"
// @Failure     400 {object} response.ErrorResponse   "Payload inválido ou charge_id ausente"
// @Failure     403 {object} response.ErrorResponse   "IP não autorizado ou assinatura inválida"
// @Failure     404 {object} response.ErrorResponse   "Cobrança não encontrada"
// @Failure     503 {object} response.ErrorResponse   "Gateway não configurado"
// @Router      /webhooks/payment [post]
func (h *PaymentWebhookHandler) Handle(c *gin.Context) {
	log := logger.FromContext(c.Request.Context()).With("handler", "PaymentWebhookHandler")
	sourceIP := c.ClientIP()
	auditEntry := WebhookAuditEntry{
		ID:         newAuditID(),
		ReceivedAt: time.Now().UTC(),
		SourceIP:   sourceIP,
		Provider:   func() string {
			if h.Gateway != nil {
				return h.Gateway.ProviderName()
			}
			return "unknown"
		}(),
	}
	defer func() {
		if auditEntry.Status != "" {
			AppendAudit(auditEntry)
		}
	}()

	// 503 — gateway não configurado
	if h.Gateway == nil {
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusServiceUnavailable
		auditEntry.ErrorMsg = "gateway not configured"
		response.Error(c, http.StatusServiceUnavailable, "payment gateway not configured")
		return
	}

	// 1. Allowlist de IP
	if len(h.AllowedIPs) > 0 {
		clientIP := c.ClientIP()
		if !allowedIP(clientIP, h.AllowedIPs) {
			log.Warn("webhook blocked: IP not in allowlist", "ip", clientIP)
			auditEntry.Status = "ip_blocked"
			auditEntry.HTTPStatus = http.StatusForbidden
			response.Error(c, http.StatusForbidden, "IP not allowed")
			return
		}
	}

	// 2. Leitura do body (limitado a 2 MB)
	body, err := io.ReadAll(io.LimitReader(c.Request.Body, 2<<20))
	if err != nil {
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		response.Error(c, http.StatusBadRequest, "failed to read request body")
		return
	}
	if len(body) > 2048 {
		auditEntry.RawPayload = string(body[:2048]) + "…"
	} else {
		auditEntry.RawPayload = string(body)
	}

	// 3. Verificação de assinatura
	if err := h.Gateway.VerifyWebhookSignature(c.Request.Header, body); err != nil {
		if errors.Is(err, providers.ErrGatewaySignatureInvalid) {
			log.Warn("webhook signature invalid", "provider", h.Gateway.ProviderName())
			auditEntry.Status = "signature_invalid"
			auditEntry.HTTPStatus = http.StatusForbidden
			response.Error(c, http.StatusForbidden, "invalid webhook signature")
			return
		}
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}

	// 4. Parse do evento
	evt, err := h.Gateway.ParseWebhookEvent(body)
	if err != nil {
		if errors.Is(err, providers.ErrGatewayEventNotRecognized) {
			log.Info("webhook event ignored (type not recognized)", "provider", h.Gateway.ProviderName())
			auditEntry.Status = "ignored"
			auditEntry.EventType = "unknown"
			auditEntry.HTTPStatus = http.StatusAccepted
			c.JSON(http.StatusAccepted, gin.H{"status": "ignored", "reason": "event type not actionable"})
			return
		}
		if errors.Is(err, providers.ErrGatewayChargeNotFound) {
			auditEntry.Status = "error"
			auditEntry.HTTPStatus = http.StatusBadRequest
			auditEntry.ErrorMsg = "charge_id missing"
			response.Error(c, http.StatusBadRequest, "charge_id missing in webhook payload")
			return
		}
		auditEntry.Status = "error"
		auditEntry.HTTPStatus = http.StatusBadRequest
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}

	// Preenche audit com dados do evento
	auditEntry.EventType = string(evt.EventType)
	auditEntry.ChargeID = evt.ChargeID
	auditEntry.ExternalID = evt.ExternalID
	auditEntry.AmountCents = evt.AmountCents

	log.Info("webhook event received",
		"provider", evt.Provider,
		"event_type", string(evt.EventType),
		"charge_id", evt.ChargeID,
		"external_id", evt.ExternalID,
		"amount_cents", evt.AmountCents,
	)

	// 5. Despacha por tipo de evento
	switch evt.EventType {
	case providers.GatewayEventPaymentConfirmed:
		tenantID, err := h.processPaymentConfirmed(c, evt)
		if tenantID != "" {
			auditEntry.TenantID = tenantID
		}
		if err != nil {
			auditEntry.Status = "error"
			auditEntry.HTTPStatus = http.StatusInternalServerError
			return // respondido dentro de processPaymentConfirmed
		}
		auditEntry.Status = "processed"
		auditEntry.HTTPStatus = http.StatusOK
		response.Success(c, "pagamento confirmado e cobrança baixada", gin.H{
			"charge_id":   evt.ChargeID,
			"external_id": evt.ExternalID,
			"provider":    evt.Provider,
		})

	case providers.GatewayEventPaymentFailed:
		log.Info("payment failed event received; no action taken", "charge_id", evt.ChargeID)
		auditEntry.Status = "ignored"
		auditEntry.HTTPStatus = http.StatusAccepted
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "none", "event_type": string(evt.EventType)})

	case providers.GatewayEventPaymentRefunded:
		log.Info("payment refunded event received; manual review required", "charge_id", evt.ChargeID)
		auditEntry.Status = "ignored"
		auditEntry.HTTPStatus = http.StatusAccepted
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "manual_review", "event_type": string(evt.EventType)})

	case providers.GatewayEventPaymentPending:
		log.Info("payment pending event received; no action taken", "charge_id", evt.ChargeID)
		c.JSON(http.StatusAccepted, gin.H{"status": "acknowledged", "action": "none", "event_type": string(evt.EventType)})

	default:
		c.JSON(http.StatusAccepted, gin.H{"status": "ignored", "reason": "event type not actionable"})
	}
}

func (h *PaymentWebhookHandler) processPaymentConfirmed(c *gin.Context, evt *providers.GatewayWebhookEvent) (string, error) {
	ctx := c.Request.Context()
	log := logger.FromContext(ctx)

	// O ChargeService requer tenantID. Para webhooks externos não há JWT,
	// então buscamos a cobrança pelo ID usando o serviço interno (qualquer tenant).
	tenantID, err := h.ChargeService.GetTenantByChargeID(ctx, evt.ChargeID)
	if err != nil {
		if errors.Is(err, chargedomain.ErrNotFound) || errors.Is(err, chargedomain.ErrChargeNotFound) {
			log.Warn("webhook: charge not found", "charge_id", evt.ChargeID)
			response.Error(c, http.StatusNotFound, "charge not found")
			return "", err
		}
		log.Error("webhook: failed to lookup charge tenant", "charge_id", evt.ChargeID, "error", err)
		response.Error(c, http.StatusInternalServerError, "internal error processing webhook")
		return "", err
	}

	// Propaga o tenant resolvido para o contexto antes da transação de baixa
	// (applyJWTClaimsHook exige tenant_id no ctx para a política de RLS do pool).
	ctx = pkgcontext.WithTenantID(ctx, tenantID)

	amountFloat := float64(evt.AmountCents) / 100.0
	paidAt := evt.PaidAt
	if paidAt.IsZero() {
		paidAt = time.Now().UTC()
	}

	_, err = h.ChargeService.MarkPaidIdempotent(
		ctx,
		tenantID,
		evt.ChargeID,
		evt.Provider, // payment_method = nome do gateway
		amountFloat,
		evt.ExternalID, // paymentID = ID externo (idempotency key)
		paidAt,
	)
	if err != nil {
		if errors.Is(err, chargedomain.ErrChargeAlreadyPaid) {
			log.Info("webhook: charge already paid (idempotent)", "charge_id", evt.ChargeID)
			// Retorna 200 para evitar reenvio pelo gateway
			response.Success(c, "cobrança já estava paga (idempotente)", gin.H{
				"charge_id": evt.ChargeID,
				"status":    "already_paid",
			})
			return tenantID, err // sinaliza ao caller que já respondemos
		}
		log.Error("webhook: failed to mark charge as paid", "charge_id", evt.ChargeID, "error", err)
		response.Error(c, http.StatusInternalServerError, "failed to process payment confirmation")
		return tenantID, err
	}
	return tenantID, nil
}

// allowedIP verifica se clientIP está na allowlist.
func allowedIP(clientIP string, allowed []string) bool {
	for _, a := range allowed {
		a = strings.TrimSpace(a)
		if a == "" {
			continue
		}
		// Suporte a CIDR e IP exato
		if strings.Contains(a, "/") {
			prefix, err := netip.ParsePrefix(a)
			if err != nil {
				continue
			}
			addr, err := netip.ParseAddr(clientIP)
			if err != nil {
				continue
			}
			if prefix.Contains(addr) {
				return true
			}
		} else if a == clientIP {
			return true
		}
	}
	return false
}
