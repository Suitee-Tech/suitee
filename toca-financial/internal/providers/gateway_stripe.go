package providers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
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

// StripeGateway adapts Stripe Checkout Sessions & Webhooks (https://stripe.com/docs/api).
type StripeGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewStripeGateway(cfg GatewayConfig) *StripeGateway {
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "https://api.stripe.com/v1"
	}
	cfg.BaseURL = base
	return &StripeGateway{
		cfg:    cfg,
		client: newGatewayHTTPClient(cfg, 15*time.Second),
	}
}

func (g *StripeGateway) ProviderName() string { return "stripe" }

func (g *StripeGateway) headers(formEncoded bool, idempotencyKey string) map[string]string {
	h := map[string]string{
		"Authorization":  "Bearer " + g.cfg.APIKey,
		"User-Agent":     "Suitee-Financial/1.0",
		"Stripe-Version": "2024-06-20",
	}
	if formEncoded {
		h["Content-Type"] = "application/x-www-form-urlencoded"
	}
	if strings.TrimSpace(idempotencyKey) != "" {
		h["Idempotency-Key"] = strings.TrimSpace(idempotencyKey)
	}
	return h
}

// Ping verifies the Stripe API key via GET /balance.
func (g *StripeGateway) Ping(ctx context.Context) error {
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/balance", nil, g.headers(false, ""))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("%w: stripe auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%w: stripe ping HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	return nil
}

func (g *StripeGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	params := url.Values{}
	methods := resolveStripeMethods(in.EnabledMethods, g.cfg.EnabledMethods)
	for _, m := range methods {
		params.Add("payment_method_types[]", m)
	}
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = fmt.Sprintf("Cobrança %s", in.ChargeID)
	}
	params.Set("line_items[0][price_data][currency]", "brl")
	params.Set("line_items[0][price_data][unit_amount]", fmt.Sprintf("%d", in.AmountCents))
	params.Set("line_items[0][price_data][product_data][name]", desc)
	params.Set("line_items[0][quantity]", "1")
	params.Set("mode", "payment")
	// Duplicate metadata onto PaymentIntent so charge.refunded carries charge_id.
	params.Set("metadata[charge_id]", in.ChargeID)
	params.Set("metadata[tenant_id]", in.TenantID)
	params.Set("payment_intent_data[metadata][charge_id]", in.ChargeID)
	params.Set("payment_intent_data[metadata][tenant_id]", in.TenantID)
	if strings.TrimSpace(in.CustomerEmail) != "" {
		params.Set("customer_email", strings.TrimSpace(in.CustomerEmail))
	}
	successURL := firstNonEmpty(in.SuccessURL, g.cfg.SuccessURL)
	cancelURL := firstNonEmpty(in.CancelURL, g.cfg.CancelURL)
	if successURL != "" {
		params.Set("success_url", successURL)
	}
	if cancelURL != "" {
		params.Set("cancel_url", cancelURL)
	}

	idemKey := strings.TrimSpace(in.IdempotencyKey)
	if idemKey == "" && in.ChargeID != "" {
		sum := sha256.Sum256([]byte(fmt.Sprintf("stripe:%s:%s:%d", in.TenantID, in.ChargeID, in.AmountCents)))
		idemKey = hex.EncodeToString(sum[:16])
	}

	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/checkout/sessions", strings.NewReader(params.Encode()), g.headers(true, idemKey))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: stripe HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(raw))
	}
	var out struct {
		ID            string `json:"id"`
		URL           string `json:"url"`
		PaymentIntent string `json:"payment_intent"`
		ExpiresAt     int64  `json:"expires_at"`
	}
	if err := json.Unmarshal(raw, &out); err != nil || out.URL == "" {
		return nil, fmt.Errorf("%w: stripe parse checkout session", ErrPaymentProviderUnavailable)
	}
	exp := time.Now().UTC().Add(24 * time.Hour)
	if out.ExpiresAt > 0 {
		exp = time.Unix(out.ExpiresAt, 0).UTC()
	}
	return &PaymentLink{
		URL:                out.URL,
		ExternalID:         out.ID,
		PSPSessionID:       out.ID,
		PSPPaymentIntentID: out.PaymentIntent,
		Provider:           "stripe",
		ExpiresAt:          exp,
	}, nil
}

// CancelPaymentLink expires an open Stripe Checkout Session (404/410/already expired = nil).
func (g *StripeGateway) CancelPaymentLink(ctx context.Context, externalID string) error {
	externalID = strings.TrimSpace(externalID)
	if externalID == "" {
		return nil
	}
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/checkout/sessions/"+url.PathEscape(externalID)+"/expire", nil, g.headers(true, ""))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	lower := strings.ToLower(string(body))
	if strings.Contains(lower, "already expired") || strings.Contains(lower, "status of `expired`") {
		return nil
	}
	return fmt.Errorf("%w: stripe expire HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
}

func (g *StripeGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	if strings.TrimSpace(g.cfg.WebhookSecret) == "" {
		return ErrGatewaySignatureInvalid
	}
	sig := header.Get("Stripe-Signature")
	if sig == "" {
		return ErrGatewaySignatureInvalid
	}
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
	payload := append([]byte(ts+"."), body...)
	expected := hmacSHA256Hex([]byte(g.cfg.WebhookSecret), payload)
	for _, candidate := range v1Sigs {
		if hmac.Equal([]byte(candidate), []byte(expected)) {
			return nil
		}
	}
	return ErrGatewaySignatureInvalid
}

func (g *StripeGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		ID       string `json:"id"`
		Type     string `json:"type"`
		Livemode *bool  `json:"livemode"`
		Data     struct {
			Object struct {
				ID                  string            `json:"id"`
				Object              string            `json:"object"`
				Metadata            map[string]string `json:"metadata"`
				AmountReceived      int64             `json:"amount_received"`
				AmountTotal         int64             `json:"amount_total"`
				AmountRefunded      int64             `json:"amount_refunded"`
				PaymentStatus       string            `json:"payment_status"`
				PaymentMethodTypes  []string          `json:"payment_method_types"`
				Created             int64             `json:"created"`
				PaymentIntent       string            `json:"payment_intent"`
				ReceiptURL          string            `json:"receipt_url"`
				HostedInvoiceURL    string            `json:"hosted_invoice_url"`
			} `json:"object"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}

	chargeID := strings.TrimSpace(payload.Data.Object.Metadata["charge_id"])
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	paymentStatus := strings.ToLower(strings.TrimSpace(payload.Data.Object.PaymentStatus))
	var eventType GatewayEventType
	switch payload.Type {
	case "checkout.session.completed":
		// Fail-closed: async methods (e.g. boleto/delayed PIX) emit completed while unpaid.
		if paymentStatus == "paid" {
			eventType = GatewayEventPaymentConfirmed
		} else {
			eventType = GatewayEventPaymentPending
		}
	case "payment_intent.succeeded", "checkout.session.async_payment_succeeded":
		eventType = GatewayEventPaymentConfirmed
	case "payment_intent.payment_failed", "checkout.session.async_payment_failed":
		eventType = GatewayEventPaymentFailed
	case "charge.refunded":
		eventType = GatewayEventPaymentRefunded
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
	method := "UNKNOWN"
	if len(payload.Data.Object.PaymentMethodTypes) > 0 {
		method = normalizePaymentMethod(payload.Data.Object.PaymentMethodTypes[0])
	}
	isSim := false
	if payload.Livemode != nil && !*payload.Livemode {
		isSim = true
	}

	evt := &GatewayWebhookEvent{
		EventType:         eventType,
		ExternalEventID:   strings.TrimSpace(payload.ID),
		ChargeID:          chargeID,
		ExternalID:        payload.Data.Object.ID,
		ProviderTenantID:  strings.TrimSpace(payload.Data.Object.Metadata["tenant_id"]),
		PaymentMethodUsed: method,
		PaymentStatus:     paymentStatus,
		AmountCents:       amount,
		RefundedCents:     payload.Data.Object.AmountRefunded,
		PaidAt:            paidAt,
		Provider:          "stripe",
		ReceiptURL:        SafeHTTPSReceiptURL(firstNonEmpty(payload.Data.Object.ReceiptURL, payload.Data.Object.HostedInvoiceURL)),
		IsSimulated:       isSim,
		RawPayload:        body,
	}
	switch {
	case strings.HasPrefix(evt.ExternalID, "cs_"):
		evt.PSPSessionID = evt.ExternalID
		evt.PSPPaymentIntentID = payload.Data.Object.PaymentIntent
	case strings.HasPrefix(evt.ExternalID, "pi_"):
		evt.PSPPaymentIntentID = evt.ExternalID
	case strings.HasPrefix(evt.ExternalID, "ch_"):
		evt.PSPChargeID = evt.ExternalID
		evt.PSPPaymentIntentID = payload.Data.Object.PaymentIntent
	}
	return evt, nil
}

// FetchPaymentReceipt resolves Stripe's public receipt_url for a charge (ch_),
// payment_intent (pi_), or checkout.session (cs_).
func (g *StripeGateway) FetchPaymentReceipt(ctx context.Context, externalID string) (string, error) {
	id := strings.TrimSpace(externalID)
	if id == "" {
		return "", ErrGatewayChargeNotFound
	}
	var endpoint string
	switch {
	case strings.HasPrefix(id, "ch_"):
		endpoint = g.cfg.BaseURL + "/charges/" + url.PathEscape(id)
	case strings.HasPrefix(id, "pi_"):
		endpoint = g.cfg.BaseURL + "/payment_intents/" + url.PathEscape(id) + "?expand[]=latest_charge"
	case strings.HasPrefix(id, "cs_"):
		endpoint = g.cfg.BaseURL + "/checkout/sessions/" + url.PathEscape(id) + "?expand[]=payment_intent.latest_charge"
	default:
		return "", nil
	}
	resp, err := doHTTP(ctx, g.client, http.MethodGet, endpoint, nil, g.headers(false, ""))
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return "", fmt.Errorf("%w: stripe auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("%w: stripe receipt HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	var parsed struct {
		ReceiptURL   string `json:"receipt_url"`
		LatestCharge struct {
			ReceiptURL string `json:"receipt_url"`
		} `json:"latest_charge"`
		PaymentIntent struct {
			LatestCharge struct {
				ReceiptURL string `json:"receipt_url"`
			} `json:"latest_charge"`
		} `json:"payment_intent"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", fmt.Errorf("%w: stripe receipt parse failed", ErrPaymentProviderUnavailable)
	}
	return SafeHTTPSReceiptURL(firstNonEmpty(
		parsed.ReceiptURL,
		parsed.LatestCharge.ReceiptURL,
		parsed.PaymentIntent.LatestCharge.ReceiptURL,
	)), nil
}

func resolveStripeMethods(inputMethods, cfgMethods []string) []string {
	src := inputMethods
	if len(src) == 0 {
		src = cfgMethods
	}
	out := make([]string, 0, len(src))
	seen := make(map[string]bool)
	for _, m := range src {
		switch normalizePaymentMethod(m) {
		case "PIX":
			if !seen["pix"] {
				seen["pix"] = true
				out = append(out, "pix")
			}
		case "CARD":
			if !seen["card"] {
				seen["card"] = true
				out = append(out, "card")
			}
		}
	}
	if len(out) == 0 {
		return []string{"pix", "card"}
	}
	return out
}
