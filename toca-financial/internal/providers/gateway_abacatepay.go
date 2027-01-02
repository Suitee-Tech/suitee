package providers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/config"
)

// AbacatePayGateway adapts AbacatePay API v1 for agency charge billing
// (distinct from AbacateSubscriptionProvider which runs SaaS billing on v2).
//
// Security (B15):
//   - X-Webhook-Secret is MANDATORY and verified against the tenant's webhook_secret.
//   - When ABACATEPAY_WEBHOOK_PUBLIC_KEY (or cfg.AbacatePayPublicKey) is set,
//     X-Webhook-Signature is ALSO verified as HMAC-SHA256 in BASE64 (never hex).
//   - devMode=true responses are rejected when Environment == "production".
type AbacatePayGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewAbacatePayGateway(cfg GatewayConfig) *AbacatePayGateway {
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "https://api.abacatepay.com/v1"
	}
	cfg.BaseURL = base
	if strings.TrimSpace(cfg.AbacatePayPublicKey) == "" {
		cfg.AbacatePayPublicKey = strings.TrimSpace(os.Getenv("ABACATEPAY_WEBHOOK_PUBLIC_KEY"))
	}
	return &AbacatePayGateway{
		cfg:    cfg,
		client: newGatewayHTTPClient(cfg, 12*time.Second),
	}
}

func (g *AbacatePayGateway) ProviderName() string { return "abacatepay" }

func (g *AbacatePayGateway) headers(contentType bool) map[string]string {
	h := map[string]string{
		"Authorization": "Bearer " + g.cfg.APIKey,
		"User-Agent":    "Suitee-Financial/1.0",
	}
	if contentType {
		h["Content-Type"] = "application/json"
	}
	return h
}

// Ping verifies AbacatePay v1 credentials via GET /customer/list.
func (g *AbacatePayGateway) Ping(ctx context.Context) error {
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/customer/list", nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("%w: abacatepay auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%w: abacatepay ping HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	return nil
}

func (g *AbacatePayGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	methods := resolveAbacateMethods(in.EnabledMethods, g.cfg.EnabledMethods)
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = fmt.Sprintf("Cobrança %s", in.ChargeID)
	}
	returnURL := strings.TrimSpace(in.CancelURL)
	if returnURL == "" {
		returnURL = strings.TrimSpace(g.cfg.CancelURL)
	}
	completionURL := strings.TrimSpace(in.SuccessURL)
	if completionURL == "" {
		completionURL = strings.TrimSpace(g.cfg.SuccessURL)
	}

	payload := map[string]any{
		"frequency":  "ONE_TIME",
		"methods":    methods,
		"externalId": in.ChargeID,
		"products": []map[string]any{
			{
				"externalId": in.ChargeID,
				"name":       desc,
				"quantity":   1,
				"price":      in.AmountCents,
			},
		},
		"metadata": map[string]string{
			"charge_id": in.ChargeID,
			"tenant_id": in.TenantID,
		},
	}
	if returnURL != "" {
		payload["returnUrl"] = returnURL
	}
	if completionURL != "" {
		payload["completionUrl"] = completionURL
	}
	if strings.TrimSpace(in.CustomerID) != "" {
		payload["customerId"] = strings.TrimSpace(in.CustomerID)
	} else {
		cust := map[string]string{
			"name":  strings.TrimSpace(in.CustomerName),
			"email": strings.TrimSpace(in.CustomerEmail),
		}
		if phone := onlyDigitsStr(in.CustomerPhone); phone != "" {
			cust["cellphone"] = phone
		}
		if doc := onlyDigitsStr(in.CustomerDoc); doc != "" {
			cust["taxId"] = doc
		}
		payload["customer"] = cust
	}

	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/billing/create", bytes.NewReader(raw), g.headers(true))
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
			DevMode   bool   `json:"devMode"`
			ExpiresAt string `json:"expiresAt"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Data.URL == "" {
		return nil, fmt.Errorf("%w: abacatepay parse response", ErrPaymentProviderUnavailable)
	}
	if out.Data.DevMode && strings.EqualFold(g.cfg.Environment, "production") {
		return nil, fmt.Errorf("%w: abacatepay returned devMode=true for production gateway", ErrPaymentProviderRejected)
	}
	exp := in.DueDate.Add(48 * time.Hour)
	minExp := time.Now().UTC().Add(24 * time.Hour)
	if exp.Before(minExp) {
		exp = minExp
	}
	if out.Data.ExpiresAt != "" {
		if t, err2 := time.Parse(time.RFC3339, out.Data.ExpiresAt); err2 == nil {
			exp = t
		}
	}
	return &PaymentLink{
		URL:         out.Data.URL,
		ExternalID:  out.Data.ID,
		PSPChargeID: out.Data.ID,
		Provider:    "abacatepay",
		ExpiresAt:   exp,
	}, nil
}

// VerifyWebhookSignature validates:
//  1. Mandatory X-Webhook-Secret matching the tenant's webhook_secret (constant-time).
//  2. Optional/global X-Webhook-Signature (HMAC-SHA256 Base64) using AbacatePay's
//     fixed public key (ABACATEPAY_WEBHOOK_PUBLIC_KEY).
func (g *AbacatePayGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	if strings.TrimSpace(g.cfg.WebhookSecret) == "" {
		return ErrGatewaySignatureInvalid
	}
	gotSecret := strings.TrimSpace(header.Get("X-Webhook-Secret"))
	if gotSecret == "" || !hmac.Equal([]byte(gotSecret), []byte(g.cfg.WebhookSecret)) {
		return ErrGatewaySignatureInvalid
	}
	pubKey := strings.TrimSpace(g.cfg.AbacatePayPublicKey)
	if pubKey == "" && (strings.EqualFold(g.cfg.Environment, "production") || config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE"))) {
		// Fail closed in production/release: static X-Webhook-Secret alone does
		// not authenticate the request body against tampering/forgery.
		return ErrGatewaySignatureInvalid
	}
	if pubKey != "" {
		sig := strings.TrimSpace(header.Get("X-Webhook-Signature"))
		if sig == "" {
			return ErrGatewaySignatureInvalid
		}
		expected := hmacSHA256Base64([]byte(pubKey), body)
		if !hmac.Equal([]byte(sig), []byte(expected)) {
			return ErrGatewaySignatureInvalid
		}
	}
	return nil
}

func (g *AbacatePayGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		ID      string `json:"id"`
		Event   string `json:"event"`
		DevMode bool   `json:"devMode"`
		Data    struct {
			ID         string `json:"id"`
			ExternalID string `json:"externalId"`
			Amount     int64  `json:"amount"`
			PaidAmount int64  `json:"paidAmount"`
			PaidAt     string `json:"paidAt"`
			Metadata   struct {
				ChargeID string `json:"charge_id"`
				TenantID string `json:"tenant_id"`
			} `json:"metadata"`
			Billing struct {
				ID         string `json:"id"`
				ExternalID string `json:"externalId"`
				Amount     int64  `json:"amount"`
				PaidAmount int64  `json:"paidAmount"`
				PaidAt     string `json:"paidAt"`
				Fee        int64  `json:"fee"`
				Metadata   struct {
					ChargeID string `json:"charge_id"`
					TenantID string `json:"tenant_id"`
				} `json:"metadata"`
			} `json:"billing"`
			Payment struct {
				Method string `json:"method"`
				Fee    int64  `json:"fee"`
			} `json:"payment"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}

	chargeID := firstNonEmpty(
		payload.Data.Billing.ExternalID,
		payload.Data.Billing.Metadata.ChargeID,
		payload.Data.ExternalID,
		payload.Data.Metadata.ChargeID,
	)
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	normEvent := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(payload.Event), ".", "_"))
	var eventType GatewayEventType
	switch normEvent {
	case "BILLING_PAID", "PAYMENT_CONFIRMED":
		eventType = GatewayEventPaymentConfirmed
	case "BILLING_FAILED", "BILLING_EXPIRED", "PAYMENT_FAILED":
		eventType = GatewayEventPaymentFailed
	case "BILLING_REFUNDED":
		eventType = GatewayEventPaymentRefunded
	case "BILLING_PENDING":
		eventType = GatewayEventPaymentPending
	default:
		return nil, ErrGatewayEventNotRecognized
	}

	amount := payload.Data.Billing.PaidAmount
	if amount == 0 {
		amount = payload.Data.Billing.Amount
	}
	if amount == 0 {
		amount = payload.Data.PaidAmount
	}
	if amount == 0 {
		amount = payload.Data.Amount
	}
	fee := payload.Data.Payment.Fee
	if fee == 0 {
		fee = payload.Data.Billing.Fee
	}
	extID := firstNonEmpty(payload.Data.Billing.ID, payload.Data.ID)
	paidAtStr := firstNonEmpty(payload.Data.Billing.PaidAt, payload.Data.PaidAt)
	paidAt := time.Now().UTC()
	if paidAtStr != "" {
		if t, err := time.Parse(time.RFC3339, paidAtStr); err == nil {
			paidAt = t
		}
	}
	tenantHint := firstNonEmpty(payload.Data.Billing.Metadata.TenantID, payload.Data.Metadata.TenantID)

	return &GatewayWebhookEvent{
		EventType:         eventType,
		ExternalEventID:   strings.TrimSpace(payload.ID),
		ChargeID:          chargeID,
		ExternalID:        extID,
		PSPChargeID:       extID,
		ProviderTenantID:  tenantHint,
		PaymentMethodUsed: normalizePaymentMethod(payload.Data.Payment.Method),
		AmountCents:       amount,
		GatewayFeeCents:   fee,
		PaidAt:            paidAt,
		Provider:          "abacatepay",
		IsSimulated:       payload.DevMode,
		RawPayload:        body,
	}, nil
}

func resolveAbacateMethods(inputMethods, cfgMethods []string) []string {
	src := inputMethods
	if len(src) == 0 {
		src = cfgMethods
	}
	out := make([]string, 0, len(src))
	seen := make(map[string]bool)
	for _, m := range src {
		norm := normalizePaymentMethod(m)
		if norm == "PIX" || norm == "CARD" {
			if !seen[norm] {
				seen[norm] = true
				out = append(out, norm)
			}
		}
	}
	if len(out) == 0 {
		return []string{"PIX"}
	}
	return out
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}
