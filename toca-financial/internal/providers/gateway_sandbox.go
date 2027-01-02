package providers

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

// SandboxGateway implements the internal Suitee payment simulator with zero
// external network calls. Multi-tenant instances (NewSandboxGatewayWithConfig)
// require real HMAC-SHA256 webhook verification and emit #token= fragment URLs.
type SandboxGateway struct {
	cfg        GatewayConfig
	requireSig bool
	// FailWith, when non-nil, is returned by CreatePaymentLink and ParseWebhookEvent.
	FailWith error
	now      func() time.Time
}

// NewSandboxGateway retains legacy zero-config behavior for unit tests.
func NewSandboxGateway() *SandboxGateway {
	return &SandboxGateway{now: time.Now}
}

// NewSandboxGatewayWithConfig enforces real HMAC-SHA256 webhook signing using
// cfg.WebhookSecret (fail-closed if empty) and emits #token= checkout URLs.
func NewSandboxGatewayWithConfig(cfg GatewayConfig) *SandboxGateway {
	return &SandboxGateway{
		cfg:        cfg,
		requireSig: true,
		now:        time.Now,
	}
}

func (g *SandboxGateway) ProviderName() string { return "sandbox" }

func (g *SandboxGateway) Ping(_ context.Context) error { return nil }

func (g *SandboxGateway) CancelPaymentLink(_ context.Context, _ string) error { return nil }

func (g *SandboxGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	if g.FailWith != nil {
		return nil, g.FailWith
	}
	if ctx.Err() != nil {
		return nil, fmt.Errorf("%w: %v", ErrPaymentProviderUnavailable, ctx.Err())
	}
	now := time.Now().UTC()
	if g.now != nil {
		now = g.now().UTC()
	}
	expiresAt := now.Add(24 * time.Hour)
	sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%s|%d|%s", in.TenantID, in.ChargeID, in.AmountCents, in.CustomerEmail)))
	digest := hex.EncodeToString(sum[:])

	var token string
	if key := resolveSandboxSigningKey(g.cfg); len(key) > 0 {
		signed, err := SignSandboxToken(key, SandboxTokenClaims{
			TenantID:    in.TenantID,
			ChargeID:    in.ChargeID,
			AmountCents: in.AmountCents,
			ExpiresAt:   expiresAt.Unix(),
		})
		if err != nil {
			return nil, err
		}
		token = signed
	}
	return &PaymentLink{
		URL:        BuildSandboxCheckoutURL(g.cfg.SandboxFrontendURL, in.ChargeID, token),
		ExternalID: "SBX-PAY-" + digest[:16],
		Provider:   "sandbox",
		ExpiresAt:  expiresAt,
	}, nil
}

// VerifyWebhookSignature enforces HMAC-SHA256 (X-Gateway-Signature) when created
// via NewSandboxGatewayWithConfig (multi-tenant). Legacy NewSandboxGateway()
// accepts unsigned payloads strictly for backwards-compatible unit tests.
func (g *SandboxGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	if !g.requireSig {
		return nil
	}
	hdr := g.cfg.WebhookHeader
	if strings.TrimSpace(hdr) == "" {
		hdr = "X-Gateway-Signature"
	}
	return verifyHMACHeaderWithOpts(header, body, g.cfg.WebhookSecret, hdr, g.cfg.WebhookSigEncoding, "sha256")
}

// ParseWebhookEvent parses a simulated payment webhook event.
func (g *SandboxGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	if g.FailWith != nil {
		return nil, g.FailWith
	}
	var evt struct {
		EventID           string `json:"event_id"`
		ChargeID          string `json:"charge_id"`
		ExternalID        string `json:"external_id"`
		AmountCents       int64  `json:"amount_cents"`
		GatewayFeeCents   int64  `json:"gateway_fee_cents"`
		RefundedCents     int64  `json:"refunded_cents"`
		PaymentMethodUsed string `json:"payment_method_used"`
		EventType         string `json:"event_type"`
		PaidAt            string `json:"paid_at"`
	}
	if err := json.Unmarshal(body, &evt); err != nil || strings.TrimSpace(evt.ChargeID) == "" {
		return nil, ErrGatewayEventNotRecognized
	}
	et := GatewayEventPaymentConfirmed
	if strings.TrimSpace(evt.EventType) != "" {
		et = GatewayEventType(strings.TrimSpace(evt.EventType))
	}
	extID := strings.TrimSpace(evt.ExternalID)
	if extID == "" {
		extID = "SBX-EXT-" + evt.ChargeID
	}
	paidAt := time.Now().UTC()
	if evt.PaidAt != "" {
		if parsed, err := time.Parse(time.RFC3339, evt.PaidAt); err == nil {
			paidAt = parsed.UTC()
		}
	}
	return &GatewayWebhookEvent{
		EventType:         et,
		ExternalEventID:   strings.TrimSpace(evt.EventID),
		ChargeID:          strings.TrimSpace(evt.ChargeID),
		ExternalID:        extID,
		PaymentMethodUsed: normalizePaymentMethod(evt.PaymentMethodUsed),
		AmountCents:       evt.AmountCents,
		GatewayFeeCents:   evt.GatewayFeeCents,
		RefundedCents:     evt.RefundedCents,
		PaidAt:            paidAt,
		Provider:          "sandbox",
		IsSimulated:       true,
		RawPayload:        body,
	}, nil
}
