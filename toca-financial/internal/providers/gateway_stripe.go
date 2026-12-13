package providers

import (
	"context"
	"crypto/hmac"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const stripeWebhookMaxSkew = 5 * time.Minute

// StripeGateway adapta o Stripe à interface PaymentGateway.
//
// Documentação: https://stripe.com/docs/api
//
// Variáveis de ambiente:
//   PAYMENT_GATEWAY_PROVIDER=stripe
//   PAYMENT_GATEWAY_API_KEY=<sk_live_... ou sk_test_...>
//   PAYMENT_GATEWAY_WEBHOOK_SECRET=<whsec_...>  (Stripe Webhook signing secret)
//   PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS=         (opcional, Stripe usa HMAC)
//
// Esta implementação cria um PaymentIntent com metadata["charge_id"] = ChargeID
// para correlação no webhook. Para pix brasileiro, usa payment_method_types=["pix"].
type StripeGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewStripeGateway(cfg GatewayConfig) *StripeGateway {
	base := cfg.BaseURL
	if base == "" {
		base = "https://api.stripe.com/v1"
	}
	cfg.BaseURL = base
	return &StripeGateway{
		cfg:    cfg,
		client: &http.Client{Timeout: 15 * time.Second},
	}
}

func (g *StripeGateway) ProviderName() string { return "stripe" }

// CreatePaymentLink cria um PaymentIntent no Stripe e retorna o client_secret
// ou um Checkout Session URL dependendo do modo.
func (g *StripeGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	// Usamos Checkout Session para ter URL pronta (não requer integração JS).
	params := url.Values{}
	params.Set("payment_method_types[]", "pix")
	params.Add("payment_method_types[]", "card")
	params.Set("line_items[0][price_data][currency]", "brl")
	params.Set("line_items[0][price_data][unit_amount]", fmt.Sprintf("%d", in.AmountCents))
	params.Set("line_items[0][price_data][product_data][name]", fmt.Sprintf("Cobrança %s", in.ChargeID))
	params.Set("line_items[0][quantity]", "1")
	params.Set("mode", "payment")
	params.Set("metadata[charge_id]", in.ChargeID)
	params.Set("metadata[tenant_id]", in.TenantID)
	params.Set("customer_email", in.CustomerEmail)
	params.Set("success_url", g.cfg.SuccessURL)
	params.Set("cancel_url", g.cfg.CancelURL)
	body := strings.NewReader(params.Encode())

	resp, err := doHTTP(ctx, g.client, "POST",
		g.cfg.BaseURL+"/checkout/sessions",
		body,
		map[string]string{
			"Authorization": "Bearer " + g.cfg.APIKey,
			"Content-Type":  "application/x-www-form-urlencoded",
			"User-Agent":    "Suitee-Financial/1.0",
			"Stripe-Version": "2024-06-20",
		},
	)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: stripe HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(raw))
	}
	var out struct {
		ID         string `json:"id"`
		URL        string `json:"url"`
		ExpiresAt  int64  `json:"expires_at"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || out.URL == "" {
		return nil, fmt.Errorf("%w: stripe parse checkout session", ErrPaymentProviderUnavailable)
	}
	exp := time.Now().UTC().Add(24 * time.Hour)
	if out.ExpiresAt > 0 {
		exp = time.Unix(out.ExpiresAt, 0).UTC()
	}
	return &PaymentLink{
		URL:        out.URL,
		ExternalID: out.ID,
		Provider:   "stripe",
		ExpiresAt:  exp,
	}, nil
}

// VerifyWebhookSignature verifica a assinatura Stripe-Signature (HMAC-SHA256 com timestamp).
// Referência: https://stripe.com/docs/webhooks/signatures
func (g *StripeGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	if strings.TrimSpace(g.cfg.WebhookSecret) == "" {
		return ErrGatewaySignatureInvalid
	}
	sig := header.Get("Stripe-Signature")
	if sig == "" {
		return ErrGatewaySignatureInvalid
	}
	// Stripe usa: "t=<ts>,v1=<hmac>[,v1=<rotated-hmac>...]"
	parts := strings.Split(sig, ",")
	var ts string
	var v1Sigs []string
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if strings.HasPrefix(p, "t=") {
			ts = strings.TrimPrefix(p, "t=")
		} else if strings.HasPrefix(p, "v1=") {
			if candidate := strings.TrimPrefix(p, "v1="); candidate != "" {
				v1Sigs = append(v1Sigs, strings.ToLower(candidate))
			}
		}
	}
	if ts == "" || len(v1Sigs) == 0 {
		return ErrGatewaySignatureInvalid
	}
	tsUnix, err := strconv.ParseInt(ts, 10, 64)
	if err != nil {
		return ErrGatewaySignatureInvalid
	}
	skew := time.Since(time.Unix(tsUnix, 0))
	if skew > stripeWebhookMaxSkew || skew < -stripeWebhookMaxSkew {
		return ErrGatewaySignatureInvalid
	}
	// payload = timestamp + "." + body
	payload := append([]byte(ts+"."), body...)
	expected := hmacSHA256Hex([]byte(g.cfg.WebhookSecret), payload)
	for _, candidate := range v1Sigs {
		if hmac.Equal([]byte(candidate), []byte(expected)) {
			return nil
		}
	}
	return ErrGatewaySignatureInvalid
}

// ParseWebhookEvent mapeia eventos do Stripe para GatewayWebhookEvent.
func (g *StripeGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		Type string `json:"type"`
		Data struct {
			Object struct {
				ID              string            `json:"id"`
				Metadata        map[string]string `json:"metadata"`
				AmountReceived  int64             `json:"amount_received"`
				AmountTotal     int64             `json:"amount_total"`
				Created         int64             `json:"created"`
				PaymentIntent   string            `json:"payment_intent"`
			} `json:"object"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}

	chargeID := payload.Data.Object.Metadata["charge_id"]
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch payload.Type {
	case "checkout.session.completed", "payment_intent.succeeded":
		eventType = GatewayEventPaymentConfirmed
	case "payment_intent.payment_failed":
		eventType = GatewayEventPaymentFailed
	case "charge.refunded":
		eventType = GatewayEventPaymentRefunded
	case "checkout.session.async_payment_succeeded":
		eventType = GatewayEventPaymentConfirmed
	case "checkout.session.async_payment_failed":
		eventType = GatewayEventPaymentFailed
	default:
		return nil, ErrGatewayEventNotRecognized
	}

	amount := payload.Data.Object.AmountReceived
	if amount == 0 {
		amount = payload.Data.Object.AmountTotal
	}
	paidAt := time.Now().UTC()
	if payload.Data.Object.Created > 0 {
		paidAt = time.Unix(payload.Data.Object.Created, 0)
	}

	return &GatewayWebhookEvent{
		EventType:   eventType,
		ChargeID:    chargeID,
		ExternalID:  payload.Data.Object.ID,
		AmountCents: amount,
		PaidAt:      paidAt,
		Provider:    "stripe",
		RawPayload:  body,
	}, nil
}

