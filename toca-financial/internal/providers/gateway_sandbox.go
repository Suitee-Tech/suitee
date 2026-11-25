package providers

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

// SandboxGateway implementa PaymentGateway com comportamento determinístico
// e sem dependências de rede. Adequado para dev, staging e testes unitários.
type SandboxGateway struct {
	// FailWith, se não-nil, é retornado por CreatePaymentLink e ParseWebhookEvent.
	FailWith error
}

func NewSandboxGateway() *SandboxGateway { return &SandboxGateway{} }

func (g *SandboxGateway) ProviderName() string { return "sandbox" }

// CreatePaymentLink satisfaz PaymentProvider.
func (g *SandboxGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	if g.FailWith != nil {
		return nil, g.FailWith
	}
	if ctx.Err() != nil {
		return nil, fmt.Errorf("%w: %v", ErrPaymentProviderUnavailable, ctx.Err())
	}
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%s|%d|%s", in.TenantID, in.ChargeID, in.AmountCents, in.CustomerEmail)))
	digest := hex.EncodeToString(sum[:])
	return &PaymentLink{
		URL:        fmt.Sprintf("https://pay.sandbox.suitee.com.br/%s/%s?amount=%d", in.TenantID, in.ChargeID, in.AmountCents),
		ExternalID: "SBX-PAY-" + digest[:16],
		Provider:   "sandbox",
		ExpiresAt:  time.Now().UTC().Add(24 * time.Hour),
	}, nil
}

// VerifyWebhookSignature no modo sandbox aceita qualquer payload.
func (g *SandboxGateway) VerifyWebhookSignature(_ http.Header, _ []byte) error { return nil }

// ParseWebhookEvent extrai o evento do payload sandbox.
// Formato esperado: {"charge_id":"...","amount_cents":1000,"event_type":"payment.confirmed"}
func (g *SandboxGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	if g.FailWith != nil {
		return nil, g.FailWith
	}
	var evt struct {
		ChargeID    string `json:"charge_id"`
		AmountCents int64  `json:"amount_cents"`
		EventType   string `json:"event_type"`
	}
	if err := json.Unmarshal(body, &evt); err != nil || evt.ChargeID == "" {
		return nil, ErrGatewayEventNotRecognized
	}
	et := GatewayEventPaymentConfirmed
	if evt.EventType != "" {
		et = GatewayEventType(evt.EventType)
	}
	return &GatewayWebhookEvent{
		EventType:   et,
		ChargeID:    evt.ChargeID,
		ExternalID:  "SBX-EXT-" + evt.ChargeID,
		AmountCents: evt.AmountCents,
		PaidAt:      time.Now().UTC(),
		Provider:    "sandbox",
		RawPayload:  body,
	}, nil
}
