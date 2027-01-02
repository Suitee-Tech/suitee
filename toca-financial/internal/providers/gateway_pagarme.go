package providers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// PagarmeGateway adapts Pagar.me Core v5 (https://docs.pagar.me/reference).
//
// Security (B17):
//   - API calls authenticate with Basic Auth base64("<apiKey>:").
//   - Webhooks authenticate primarily with Basic Auth matching webhook_secret.
//   - Legacy X-Hub-Signature (sha1= or sha256=) is accepted only when sent
//     explicitly without an Authorization header.
type PagarmeGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewPagarmeGateway(cfg GatewayConfig) *PagarmeGateway {
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "https://api.pagar.me/core/v5"
	}
	cfg.BaseURL = base
	return &PagarmeGateway{
		cfg:    cfg,
		client: newGatewayHTTPClient(cfg, 15*time.Second),
	}
}

func (g *PagarmeGateway) ProviderName() string { return "pagarme" }

func (g *PagarmeGateway) headers(contentType bool) map[string]string {
	basic := base64.StdEncoding.EncodeToString([]byte(g.cfg.APIKey + ":"))
	h := map[string]string{
		"Authorization": "Basic " + basic,
		"User-Agent":    "Suitee-Financial/1.0",
	}
	if contentType {
		h["Content-Type"] = "application/json"
	}
	return h
}

func (g *PagarmeGateway) Ping(ctx context.Context) error {
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/orders?size=1", nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("%w: pagarme auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%w: pagarme ping HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	return nil
}

func (g *PagarmeGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = fmt.Sprintf("Cobrança %s", in.ChargeID)
	}
	doc := onlyDigitsStr(in.CustomerDoc)
	custType := "individual"
	docType := "CPF"
	if len(doc) == 14 {
		custType = "company"
		docType = "CNPJ"
	}
	customer := map[string]any{
		"name":          firstNonEmpty(in.CustomerName, "Pagador Suitee"),
		"email":         strings.TrimSpace(in.CustomerEmail),
		"type":          custType,
		"document":      doc,
		"document_type": docType,
	}
	if phone := onlyDigitsStr(in.CustomerPhone); len(phone) >= 10 {
		area := phone[:2]
		number := phone[2:]
		if strings.HasPrefix(phone, "55") && len(phone) >= 12 {
			area = phone[2:4]
			number = phone[4:]
		}
		customer["phones"] = map[string]any{
			"mobile_phone": map[string]string{
				"country_code": "55",
				"area_code":    area,
				"number":       number,
			},
		}
	}

	payments := buildPagarmePayments(in, g.cfg)
	payload := map[string]any{
		"code":     in.ChargeID,
		"closed":   true,
		"customer": customer,
		"items": []map[string]any{
			{
				"amount":      in.AmountCents,
				"description": desc,
				"quantity":    1,
				"code":        in.ChargeID,
			},
		},
		"payments": payments,
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/orders", bytes.NewReader(raw), g.headers(true))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: pagarme HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
	}
	var out struct {
		ID      string `json:"id"`
		Charges []struct {
			ID              string `json:"id"`
			LastTransaction struct {
				QRCode     string `json:"qr_code"`
				QRCodeURL  string `json:"qr_code_url"`
				PDF        string `json:"pdf"`
				URL        string `json:"url"`
				Line       string `json:"line"`
				PaymentURL string `json:"payment_url"`
			} `json:"last_transaction"`
		} `json:"charges"`
		Checkouts []struct {
			PaymentURL string `json:"payment_url"`
		} `json:"checkouts"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, fmt.Errorf("%w: pagarme parse response", ErrPaymentProviderUnavailable)
	}
	link := &PaymentLink{
		ExternalID: out.ID,
		PSPOrderID: out.ID,
		Provider:   "pagarme",
		// Pagar.me checkout/PIX payloads use expires_in=86400 (24h).
		ExpiresAt: time.Now().UTC().Add(24 * time.Hour),
	}
	if len(out.Charges) > 0 {
		ch := out.Charges[0]
		link.PSPChargeID = ch.ID
		if ch.ID != "" {
			link.ExternalID = ch.ID
		}
		lt := ch.LastTransaction
		link.PixQRCode = lt.QRCode
		link.BoletoURL = lt.PDF
		link.BoletoDigitableLine = lt.Line
		link.URL = firstNonEmpty(lt.PaymentURL, lt.URL, lt.PDF, lt.QRCodeURL)
	}
	if link.URL == "" && len(out.Checkouts) > 0 {
		link.URL = out.Checkouts[0].PaymentURL
	}
	if link.URL == "" {
		return nil, fmt.Errorf("%w: pagarme response missing payment url", ErrPaymentProviderUnavailable)
	}
	return link, nil
}

// CancelPaymentLink cancels a Pagar.me Core v5 charge via DELETE /charges/{id}.
func (g *PagarmeGateway) CancelPaymentLink(ctx context.Context, externalID string) error {
	externalID = strings.TrimSpace(externalID)
	if externalID == "" {
		return nil
	}
	// Multi-method Checkout links store an order ID (or_...), not a charge ID
	// (ch_...). Calling DELETE /charges/or_... returns 404 and would falsely
	// treat the live Checkout URL as cancelled.
	if strings.HasPrefix(externalID, "or_") {
		return fmt.Errorf("%w: pagarme checkout order %s requires manual cancellation in provider dashboard", ErrPaymentProviderRejected, externalID)
	}
	resp, err := doHTTP(ctx, g.client, http.MethodDelete, g.cfg.BaseURL+"/charges/"+url.PathEscape(externalID), nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNoContent ||
		resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return fmt.Errorf("%w: pagarme cancel HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
}

func (g *PagarmeGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	secret := strings.TrimSpace(g.cfg.WebhookSecret)
	if secret == "" {
		return ErrGatewaySignatureInvalid
	}
	if authHdr := strings.TrimSpace(header.Get("Authorization")); authHdr != "" {
		if !strings.HasPrefix(strings.ToLower(authHdr), "basic ") {
			return ErrGatewaySignatureInvalid
		}
		decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(authHdr[6:]))
		if err != nil {
			return ErrGatewaySignatureInvalid
		}
		parts := strings.SplitN(string(decoded), ":", 2)
		if len(parts) != 2 {
			return ErrGatewaySignatureInvalid
		}
		if hmac.Equal([]byte(parts[0]), []byte(secret)) || hmac.Equal([]byte(parts[1]), []byte(secret)) {
			return nil
		}
		return ErrGatewaySignatureInvalid
	}
	// Legacy X-Hub-Signature fallback (sha1=<hex> or sha256=<hex>)
	if strings.TrimSpace(header.Get("X-Hub-Signature")) != "" {
		algo := strings.ToLower(strings.TrimSpace(g.cfg.WebhookSigAlgo))
		if algo == "" {
			algo = "sha1"
		}
		return verifyHMACHeaderWithOpts(header, body, secret, "X-Hub-Signature", "hex", algo)
	}
	return ErrGatewaySignatureInvalid
}

func (g *PagarmeGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Data struct {
			ID            string `json:"id"`
			Code          string `json:"code"`
			Amount        int64  `json:"amount"`
			PaidAmount    int64  `json:"paid_amount"`
			PaymentMethod string `json:"payment_method"`
			Status        string `json:"status"`
			PaidAt        string `json:"paid_at"`
			URL           string `json:"url"`
			LastTransaction struct {
				ReceiptURL string `json:"receipt_url"`
				URL        string `json:"url"`
			} `json:"last_transaction"`
			Order         struct {
				ID   string `json:"id"`
				Code string `json:"code"`
			} `json:"order"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	chargeID := firstNonEmpty(payload.Data.Code, payload.Data.Order.Code)
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}
	var eventType GatewayEventType
	switch strings.ToLower(strings.TrimSpace(payload.Type)) {
	case "order.paid", "charge.paid":
		eventType = GatewayEventPaymentConfirmed
	case "order.payment_failed", "charge.payment_failed":
		eventType = GatewayEventPaymentFailed
	case "charge.refunded":
		eventType = GatewayEventPaymentRefunded
	default:
		return nil, ErrGatewayEventNotRecognized
	}
	amount := payload.Data.PaidAmount
	if amount == 0 {
		amount = payload.Data.Amount
	}
	paidAt := time.Now().UTC()
	if payload.Data.PaidAt != "" {
		if t, err := time.Parse(time.RFC3339, payload.Data.PaidAt); err == nil {
			paidAt = t
		}
	}
	evt := &GatewayWebhookEvent{
		EventType:         eventType,
		ExternalEventID:   strings.TrimSpace(payload.ID),
		ChargeID:          chargeID,
		ExternalID:        payload.Data.ID,
		PaymentMethodUsed: normalizePaymentMethod(payload.Data.PaymentMethod),
		PaymentStatus:     strings.ToLower(strings.TrimSpace(payload.Data.Status)),
		AmountCents:       amount,
		PaidAt:            paidAt,
		Provider:          "pagarme",
		ReceiptURL:        SafeHTTPSReceiptURL(firstNonEmpty(payload.Data.LastTransaction.ReceiptURL, payload.Data.LastTransaction.URL, payload.Data.URL)),
		RawPayload:        body,
	}
	if strings.HasPrefix(payload.Data.ID, "or_") {
		evt.PSPOrderID = payload.Data.ID
	} else if strings.HasPrefix(payload.Data.ID, "ch_") {
		evt.PSPChargeID = payload.Data.ID
		evt.PSPOrderID = payload.Data.Order.ID
	}
	if eventType == GatewayEventPaymentRefunded {
		evt.RefundedCents = amount
	}
	return evt, nil
}

func buildPagarmePayments(in PaymentLinkInput, cfg GatewayConfig) []map[string]any {
	rawMethods := in.EnabledMethods
	if len(rawMethods) == 0 {
		rawMethods = cfg.EnabledMethods
	}
	norm := make([]string, 0, len(rawMethods))
	seen := make(map[string]bool, len(rawMethods))
	for _, m := range rawMethods {
		nm := normalizePaymentMethod(m)
		if nm != "" && !seen[nm] {
			seen[nm] = true
			norm = append(norm, nm)
		}
	}
	method := "CHECKOUT"
	if len(norm) == 1 {
		method = norm[0]
	}
	successURL := firstNonEmpty(in.SuccessURL, cfg.SuccessURL)
	switch method {
	case "PIX":
		return []map[string]any{
			{
				"payment_method": "pix",
				"pix": map[string]any{
					"expires_in": 86400,
				},
			},
		}
	case "BOLETO":
		return []map[string]any{
			{
				"payment_method": "boleto",
				"boleto": map[string]any{
					"due_at":       in.DueDate.UTC().Format(time.RFC3339),
					"instructions": "Pagar até o vencimento.",
				},
			},
		}
	default:
		accepted := make([]string, 0, 3)
		for _, m := range norm {
			switch m {
			case "PIX":
				accepted = append(accepted, "pix")
			case "BOLETO":
				accepted = append(accepted, "boleto")
			case "CARD", "CREDIT_CARD":
				accepted = append(accepted, "credit_card")
			}
		}
		if len(accepted) == 0 {
			accepted = []string{"pix", "boleto", "credit_card"}
		}
		return []map[string]any{
			{
				"payment_method": "checkout",
				"checkout": map[string]any{
					"expires_in":               86400,
					"accepted_payment_methods": accepted,
					"success_url":              successURL,
				},
			},
		}
	}
}
