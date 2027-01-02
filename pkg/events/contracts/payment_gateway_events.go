package contracts

import (
	"fmt"
	"strings"

	"github.com/google/uuid"
)

// Must match pkg/events/dedup.go notificationNamespace so event IDs remain
// byte-for-byte identical without creating a pkg/events <-> contracts cycle.
var paymentGatewayEventNamespace = uuid.MustParse("d7b8e6e6-7e16-5d3b-9c5b-1f87a5e8cd6e")

func derivePaymentGatewayEventID(parts ...string) string {
	cleaned := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		cleaned = append(cleaned, p)
	}
	if len(cleaned) == 0 {
		return uuid.New().String()
	}
	return uuid.NewSHA1(paymentGatewayEventNamespace, []byte(strings.Join(cleaned, "|"))).String()
}

// PaymentGatewayUpdatedEventPayload carries ONLY metadata about a tenant
// gateway revision change — NEVER API keys, webhook secrets, or webhook keys.
// Subscribers (one exclusive fanout queue per toca-financial replica) use it
// to invalidate their local GatewayResolver cache and reset circuit breakers.
type PaymentGatewayUpdatedEventPayload struct {
	TenantID        string `json:"tenant_id"`
	GatewayConfigID string `json:"gateway_config_id"`
	Provider        string `json:"provider"`
	Environment     string `json:"environment"`
	Revision        int    `json:"revision"`
	ChangeType      string `json:"change_type"` // created | credentials_updated | webhook_key_rotated | activated | moved_to_webhook_only | disabled | deleted
	ChangedAt       string `json:"changed_at"`  // RFC3339 UTC
}

type PaymentGatewayUpdatedEvent struct {
	EventIDVal string                            `json:"event_id"`
	Data       PaymentGatewayUpdatedEventPayload `json:"payload"`
}

func (e PaymentGatewayUpdatedEvent) EventID() string {
	if e.EventIDVal != "" {
		return e.EventIDVal
	}
	return derivePaymentGatewayEventID(
		"financial.payment_gateway.updated",
		e.Data.TenantID,
		e.Data.GatewayConfigID,
		fmt.Sprintf("%d", e.Data.Revision),
	)
}

func (e PaymentGatewayUpdatedEvent) Name() string         { return "financial.payment_gateway.updated" }
func (e PaymentGatewayUpdatedEvent) Payload() interface{} { return e.Data }

// ChargeSandboxPaidEventPayload signals completion of a sandbox/simulated
// charge. Isolated from charge.paid so NO real financial, fiscal, transfer, or
// notification consumer reacts to simulated payments.
type ChargeSandboxPaidEventPayload struct {
	ChargeID        string `json:"charge_id"`
	TenantID        string `json:"tenant_id"`
	GatewayConfigID string `json:"gateway_config_id"`
	ExternalID      string `json:"external_id"`
	AmountCents     int64  `json:"amount_cents"`
	SimulatedAt     string `json:"simulated_at"` // RFC3339 UTC
}

type ChargeSandboxPaidEvent struct {
	EventIDVal string                        `json:"event_id"`
	Data       ChargeSandboxPaidEventPayload `json:"payload"`
}

func (e ChargeSandboxPaidEvent) EventID() string {
	if e.EventIDVal != "" {
		return e.EventIDVal
	}
	return derivePaymentGatewayEventID(
		"charge.sandbox_paid",
		e.Data.TenantID,
		e.Data.ChargeID,
		e.Data.ExternalID,
	)
}

func (e ChargeSandboxPaidEvent) Name() string         { return "charge.sandbox_paid" }
func (e ChargeSandboxPaidEvent) Payload() interface{} { return e.Data }

// PaymentFailedEventPayload reports a declined/expired payment webhook for
// internal finance alerting.
type PaymentFailedEventPayload struct {
	ChargeID        string `json:"charge_id"`
	TenantID        string `json:"tenant_id"`
	Provider        string `json:"provider"`
	Environment     string `json:"environment"`
	ExternalEventID string `json:"external_event_id,omitempty"`
	ExternalID      string `json:"external_id"`
	FailureReason   string `json:"failure_reason,omitempty"`
	IsSimulated     bool   `json:"is_simulated,omitempty"`
	OccurredAt      string `json:"occurred_at"` // RFC3339 UTC
}

type PaymentFailedEvent struct {
	EventIDVal string                    `json:"event_id"`
	Data       PaymentFailedEventPayload `json:"payload"`
}

func (e PaymentFailedEvent) EventID() string {
	if e.EventIDVal != "" {
		return e.EventIDVal
	}
	key := e.Data.ExternalEventID
	if key == "" {
		key = e.Data.ExternalID
	}
	return derivePaymentGatewayEventID("payment.failed", e.Data.TenantID, e.Data.Provider, key)
}

func (e PaymentFailedEvent) Name() string         { return "payment.failed" }
func (e PaymentFailedEvent) Payload() interface{} { return e.Data }

// PaymentRefundedReviewRequiredEventPayload triggers manual finance review
// (and optional 1-click ChargeService.Reverse()) upon refund/chargeback.
type PaymentRefundedReviewRequiredEventPayload struct {
	ChargeID        string `json:"charge_id"`
	TenantID        string `json:"tenant_id"`
	Provider        string `json:"provider"`
	Environment     string `json:"environment"`
	ExternalEventID string `json:"external_event_id,omitempty"`
	ExternalID      string `json:"external_id"`
	RefundedCents   int64  `json:"refunded_cents"`
	IsPartial       bool   `json:"is_partial,omitempty"`
	IsSimulated     bool   `json:"is_simulated,omitempty"`
	OccurredAt      string `json:"occurred_at"` // RFC3339 UTC
}

type PaymentRefundedReviewRequiredEvent struct {
	EventIDVal string                                    `json:"event_id"`
	Data       PaymentRefundedReviewRequiredEventPayload `json:"payload"`
}

func (e PaymentRefundedReviewRequiredEvent) EventID() string {
	if e.EventIDVal != "" {
		return e.EventIDVal
	}
	key := e.Data.ExternalEventID
	if key == "" {
		key = e.Data.ExternalID
	}
	return derivePaymentGatewayEventID(
		"payment.refunded_review_required",
		e.Data.TenantID,
		e.Data.Provider,
		key,
		fmt.Sprintf("%d", e.Data.RefundedCents),
	)
}

func (e PaymentRefundedReviewRequiredEvent) Name() string         { return "payment.refunded_review_required" }
func (e PaymentRefundedReviewRequiredEvent) Payload() interface{} { return e.Data }
