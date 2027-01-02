package providers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// GenericGateway handles custom webhook-only gateways with configurable
// header name and hex/base64 HMAC-SHA256 encoding. SHA-1 is refused.
type GenericGateway struct {
	cfg GatewayConfig
}

func NewGenericGateway(cfg GatewayConfig) *GenericGateway {
	return &GenericGateway{cfg: cfg}
}

func (g *GenericGateway) ProviderName() string { return "generic" }

func (g *GenericGateway) CreatePaymentLink(_ context.Context, _ PaymentLinkInput) (*PaymentLink, error) {
	return nil, fmt.Errorf("%w: generic gateway does not create payment links; manage externally and push webhook", ErrPaymentProviderRejected)
}

func (g *GenericGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	if strings.EqualFold(strings.TrimSpace(g.cfg.WebhookSigAlgo), "sha1") {
		return ErrGatewaySignatureInvalid
	}
	return verifyHMACHeaderWithOpts(header, body, g.cfg.WebhookSecret, g.cfg.WebhookHeader, g.cfg.WebhookSigEncoding, "sha256")
}

func (g *GenericGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		EventID           string `json:"event_id"`
		EventType         string `json:"event_type"`
		ChargeID          string `json:"charge_id"`
		ExternalID        string `json:"external_id"`
		PaymentMethodUsed string `json:"payment_method_used"`
		AmountCents       int64  `json:"amount_cents"`
		GatewayFeeCents   int64  `json:"gateway_fee_cents"`
		RefundedCents     int64  `json:"refunded_cents"`
		PaidAt            string `json:"paid_at"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	if strings.TrimSpace(payload.ChargeID) == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch strings.ToLower(strings.TrimSpace(payload.EventType)) {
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
		EventType:         eventType,
		ExternalEventID:   strings.TrimSpace(payload.EventID),
		ChargeID:          strings.TrimSpace(payload.ChargeID),
		ExternalID:        strings.TrimSpace(payload.ExternalID),
		PaymentMethodUsed: normalizePaymentMethod(payload.PaymentMethodUsed),
		AmountCents:       payload.AmountCents,
		GatewayFeeCents:   payload.GatewayFeeCents,
		RefundedCents:     payload.RefundedCents,
		PaidAt:            paidAt,
		Provider:          "generic",
		RawPayload:        body,
	}, nil
}
