package providers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// AbacatePayGateway adapta o AbacatePay à interface PaymentGateway para
// cobranças avulsas (pix/boleto). Distinto do AbacateSubscriptionProvider
// que gerencia assinaturas SaaS da plataforma.
//
// Documentação: https://docs.abacatepay.com
//
// Variáveis de ambiente:
//   PAYMENT_GATEWAY_PROVIDER=abacatepay
//   PAYMENT_GATEWAY_API_KEY=<API_KEY AbacatePay>
//   PAYMENT_GATEWAY_WEBHOOK_SECRET=<webhookSecret configurado no painel>
//   PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS=<IPs AbacatePay, opcional>
type AbacatePayGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewAbacatePayGateway(cfg GatewayConfig) *AbacatePayGateway {
	base := cfg.BaseURL
	if base == "" {
		base = "https://api.abacatepay.com/v1"
	}
	cfg.BaseURL = strings.TrimRight(base, "/")
	return &AbacatePayGateway{
		cfg:    cfg,
		client: &http.Client{Timeout: 12 * time.Second},
	}
}

func (g *AbacatePayGateway) ProviderName() string { return "abacatepay" }

func (g *AbacatePayGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	payload := map[string]any{
		"amount":      in.AmountCents,
		"description": fmt.Sprintf("Cobrança %s", in.ChargeID),
		"customer": map[string]string{
			"name":  in.CustomerName,
			"email": in.CustomerEmail,
		},
		"metadata": map[string]string{
			"charge_id": in.ChargeID,
			"tenant_id": in.TenantID,
		},
		"expiresAt": in.DueDate.Add(48 * time.Hour).Format(time.RFC3339),
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, "POST",
		g.cfg.BaseURL+"/billing/create",
		bytes.NewReader(raw),
		map[string]string{
			"Authorization": "Bearer " + g.cfg.APIKey,
			"Content-Type":  "application/json",
			"User-Agent":    "Suitee-Financial/1.0",
		},
	)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: abacatepay HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
	}
	var out struct {
		Data struct {
			ID        string `json:"id"`
			URL       string `json:"url"`
			ExpiresAt string `json:"expiresAt"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Data.URL == "" {
		return nil, fmt.Errorf("%w: abacatepay parse response", ErrPaymentProviderUnavailable)
	}
	exp := in.DueDate.Add(48 * time.Hour)
	if out.Data.ExpiresAt != "" {
		if t, err2 := time.Parse(time.RFC3339, out.Data.ExpiresAt); err2 == nil {
			exp = t
		}
	}
	return &PaymentLink{
		URL:        out.Data.URL,
		ExternalID: out.Data.ID,
		Provider:   "abacatepay",
		ExpiresAt:  exp,
	}, nil
}

// VerifyWebhookSignature verifica o X-Webhook-Signature (HMAC-SHA256) do AbacatePay.
func (g *AbacatePayGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	return verifyHMACHeader(header, body, g.cfg.WebhookSecret, "X-Webhook-Signature")
}

// ParseWebhookEvent mapeia o payload do AbacatePay para GatewayWebhookEvent.
func (g *AbacatePayGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		Event string `json:"event"`
		Data  struct {
			ID       string `json:"id"`
			Metadata struct {
				ChargeID string `json:"charge_id"`
				TenantID string `json:"tenant_id"`
			} `json:"metadata"`
			Amount    int64  `json:"amount"`
			PaidAt    string `json:"paidAt"`
			CreatedAt string `json:"createdAt"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	chargeID := payload.Data.Metadata.ChargeID
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch strings.ToUpper(payload.Event) {
	case "BILLING_PAID", "PAYMENT_CONFIRMED":
		eventType = GatewayEventPaymentConfirmed
	case "BILLING_FAILED", "PAYMENT_FAILED":
		eventType = GatewayEventPaymentFailed
	case "BILLING_REFUNDED":
		eventType = GatewayEventPaymentRefunded
	case "BILLING_PENDING":
		eventType = GatewayEventPaymentPending
	default:
		return nil, ErrGatewayEventNotRecognized
	}

	paidAt := time.Now().UTC()
	if payload.Data.PaidAt != "" {
		if t, err := time.Parse(time.RFC3339, payload.Data.PaidAt); err == nil {
			paidAt = t
		}
	}
	return &GatewayWebhookEvent{
		EventType:   eventType,
		ChargeID:    chargeID,
		ExternalID:  payload.Data.ID,
		AmountCents: payload.Data.Amount,
		PaidAt:      paidAt,
		Provider:    "abacatepay",
		RawPayload:  body,
	}, nil
}
