package providers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// GenericGateway é o adaptador para gateways não listados explicitamente.
// O host hospedeiro configura:
//   - PAYMENT_GATEWAY_WEBHOOK_SECRET  → HMAC-SHA256 do body
//   - PAYMENT_GATEWAY_WEBHOOK_HEADER  → nome do header (default X-Gateway-Signature)
//   - PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS → allowlist de IPs opcional
//
// CreatePaymentLink retorna 501 Not Implemented — o host deve implementar
// a criação de links fora da plataforma e chamar /webhooks/payment
// manualmente (ou usar o endpoint de baixa manual existente).
//
// Formato do webhook esperado (JSON):
//
//	{
//	  "event_type":   "payment.confirmed",   // obrigatório
//	  "charge_id":    "<toca charge UUID>",  // obrigatório
//	  "external_id":  "<ID no seu gateway>", // opcional
//	  "amount_cents": 150000,                // centavos
//	  "paid_at":      "2026-01-15T14:30:00Z" // RFC3339, opcional
//	}
type GenericGateway struct {
	cfg GatewayConfig
}

func NewGenericGateway(cfg GatewayConfig) *GenericGateway {
	return &GenericGateway{cfg: cfg}
}

func (g *GenericGateway) ProviderName() string { return "generic" }

// CreatePaymentLink não é suportado no modo generic — o operador gerencia
// links externamente.
func (g *GenericGateway) CreatePaymentLink(_ context.Context, _ PaymentLinkInput) (*PaymentLink, error) {
	return nil, fmt.Errorf("%w: generic gateway does not create payment links; manage externally and push webhook", ErrPaymentProviderRejected)
}

// VerifyWebhookSignature verifica HMAC-SHA256 no header configurado.
func (g *GenericGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	return verifyHMACHeader(header, body, g.cfg.WebhookSecret, g.cfg.WebhookHeader)
}

// ParseWebhookEvent lê o payload genérico.
func (g *GenericGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		EventType   string `json:"event_type"`
		ChargeID    string `json:"charge_id"`
		ExternalID  string `json:"external_id"`
		AmountCents int64  `json:"amount_cents"`
		PaidAt      string `json:"paid_at"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	if payload.ChargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch strings.ToLower(payload.EventType) {
	case "payment.confirmed", "paid", "completed":
		eventType = GatewayEventPaymentConfirmed
	case "payment.failed", "failed", "declined":
		eventType = GatewayEventPaymentFailed
	case "payment.refunded", "refunded":
		eventType = GatewayEventPaymentRefunded
	case "payment.pending", "pending":
		eventType = GatewayEventPaymentPending
	default:
		return nil, ErrGatewayEventNotRecognized
	}

	paidAt := time.Now().UTC()
	if payload.PaidAt != "" {
		if t, err := time.Parse(time.RFC3339, payload.PaidAt); err == nil {
			paidAt = t
		}
	}
	return &GatewayWebhookEvent{
		EventType:   eventType,
		ChargeID:    payload.ChargeID,
		ExternalID:  payload.ExternalID,
		AmountCents: payload.AmountCents,
		PaidAt:      paidAt,
		Provider:    "generic",
		RawPayload:  body,
	}, nil
}
