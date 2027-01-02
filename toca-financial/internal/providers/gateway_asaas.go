package providers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// AsaasGateway adapts Asaas API v3 (https://docs.asaas.com/reference).
type AsaasGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewAsaasGateway(cfg GatewayConfig) *AsaasGateway {
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		if strings.EqualFold(cfg.Environment, "sandbox") {
			base = "https://api-sandbox.asaas.com/v3"
		} else {
			base = "https://api.asaas.com/v3"
		}
	}
	cfg.BaseURL = base
	return &AsaasGateway{
		cfg:    cfg,
		client: newGatewayHTTPClient(cfg, 15*time.Second),
	}
}

func (g *AsaasGateway) ProviderName() string { return "asaas" }

func (g *AsaasGateway) headers(contentType bool) map[string]string {
	h := map[string]string{
		"access_token": g.cfg.APIKey,
		"User-Agent":   "Suitee-Financial/1.0",
	}
	if contentType {
		h["Content-Type"] = "application/json"
	}
	return h
}

// Ping verifies the Asaas API key via GET /myAccount/status.
func (g *AsaasGateway) Ping(ctx context.Context) error {
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/myAccount/status", nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("%w: asaas auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%w: asaas ping HTTP %d: %s", ErrPaymentProviderUnavailable, resp.StatusCode, string(body))
	}
	return nil
}

// EnsureCustomer looks up an Asaas customer by CPF/CNPJ and creates one if absent.
func (g *AsaasGateway) EnsureCustomer(ctx context.Context, in PaymentLinkInput) (string, error) {
	if strings.TrimSpace(in.CustomerID) != "" {
		return strings.TrimSpace(in.CustomerID), nil
	}
	doc := onlyDigitsStr(in.CustomerDoc)
	if doc != "" {
		resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/customers?cpfCnpj="+url.QueryEscape(doc), nil, g.headers(false))
		if err != nil {
			return "", err
		}
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		resp.Body.Close()
		if resp.StatusCode >= 200 && resp.StatusCode < 300 {
			var list struct {
				Data []struct {
					ID string `json:"id"`
				} `json:"data"`
			}
			if json.Unmarshal(raw, &list) == nil && len(list.Data) > 0 && list.Data[0].ID != "" {
				return list.Data[0].ID, nil
			}
		}
	}
	payload := map[string]any{
		"name":  strings.TrimSpace(in.CustomerName),
		"email": strings.TrimSpace(in.CustomerEmail),
	}
	if payload["name"] == "" {
		payload["name"] = "Pagador Suitee"
	}
	if doc != "" {
		payload["cpfCnpj"] = doc
	}
	if phone := onlyDigitsStr(in.CustomerPhone); phone != "" {
		payload["mobilePhone"] = phone
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/customers", bytes.NewReader(raw), g.headers(true))
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("%w: asaas customer HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.ID == "" {
		return "", fmt.Errorf("%w: asaas customer parse failed", ErrPaymentProviderUnavailable)
	}
	return out.ID, nil
}

// FindPaymentByExternalRef checks for an existing Asaas payment linked to chargeID.
func (g *AsaasGateway) FindPaymentByExternalRef(ctx context.Context, chargeID string) (*PaymentLink, error) {
	if strings.TrimSpace(chargeID) == "" {
		return nil, nil
	}
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/payments?externalReference="+url.QueryEscape(chargeID), nil, g.headers(false))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: asaas lookup HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	var list struct {
		Data []struct {
			ID          string  `json:"id"`
			Status      string  `json:"status"`
			Value       float64 `json:"value"`
			InvoiceURL  string  `json:"invoiceUrl"`
			BankSlipURL string  `json:"bankSlipUrl"`
			DueDate     string  `json:"dueDate"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, fmt.Errorf("%w: asaas lookup parse failed", ErrPaymentProviderUnavailable)
	}
	for _, item := range list.Data {
		st := strings.ToUpper(strings.TrimSpace(item.Status))
		if st != "PENDING" && st != "AWAITING_RISK_ANALYSIS" {
			continue
		}
		linkURL := item.InvoiceURL
		if linkURL == "" {
			linkURL = item.BankSlipURL
		}
		exp := time.Now().UTC().Add(48 * time.Hour)
		if d, err := time.Parse("2006-01-02", item.DueDate); err == nil {
			exp = d.Add(48 * time.Hour)
		}
		if !exp.After(time.Now().UTC()) {
			continue
		}
		return &PaymentLink{
			URL:         linkURL,
			ExternalID:  item.ID,
			PSPChargeID: item.ID,
			Provider:    "asaas",
			ExpiresAt:   exp,
		}, nil
	}
	return nil, nil
}

func (g *AsaasGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	customerRef := strings.TrimSpace(in.CustomerID)
	if customerRef == "" && onlyDigitsStr(in.CustomerDoc) != "" {
		var err error
		customerRef, err = g.EnsureCustomer(ctx, in)
		if err != nil {
			return nil, err
		}
	}
	if customerRef == "" {
		customerRef = strings.TrimSpace(in.CustomerEmail)
	}

	billingType := resolveAsaasBillingType(in.EnabledMethods, g.cfg.EnabledMethods)
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = fmt.Sprintf("Cobrança %s", in.ChargeID)
	}
	payload := map[string]any{
		"customer":          customerRef,
		"billingType":       billingType,
		"value":             float64(in.AmountCents) / 100.0,
		"dueDate":           in.DueDate.Format("2006-01-02"),
		"description":       desc,
		"externalReference": in.ChargeID,
		"postalService":     false,
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/payments", bytes.NewReader(raw), g.headers(true))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 500 || resp.StatusCode == http.StatusTooManyRequests {
		return nil, fmt.Errorf("%w: asaas HTTP %d: %s", ErrPaymentProviderUnavailable, resp.StatusCode, string(body))
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: asaas HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
	}
	var out struct {
		ID          string `json:"id"`
		BankSlipURL string `json:"bankSlipUrl"`
		InvoiceURL  string `json:"invoiceUrl"`
		DueDate     string `json:"dueDate"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, fmt.Errorf("%w: asaas parse response", ErrPaymentProviderUnavailable)
	}
	linkURL := out.InvoiceURL
	if linkURL == "" {
		linkURL = out.BankSlipURL
	}
	due := in.DueDate.Add(48 * time.Hour)
	minExp := time.Now().UTC().Add(24 * time.Hour)
	if due.Before(minExp) {
		due = minExp
	}
	return &PaymentLink{
		URL:                linkURL,
		ExternalID:         out.ID,
		PSPChargeID:        out.ID,
		BoletoURL:          out.BankSlipURL,
		CustomerExternalID: customerRef,
		Provider:           "asaas",
		ExpiresAt:          due,
	}, nil
}

// CancelPaymentLink deletes an open Asaas payment (404/410 treated as idempotent success).
func (g *AsaasGateway) CancelPaymentLink(ctx context.Context, externalID string) error {
	externalID = strings.TrimSpace(externalID)
	if externalID == "" {
		return nil
	}
	resp, err := doHTTP(ctx, g.client, http.MethodDelete, g.cfg.BaseURL+"/payments/"+url.PathEscape(externalID), nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNoContent ||
		resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return nil
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return fmt.Errorf("%w: asaas cancel HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
}

func (g *AsaasGateway) VerifyWebhookSignature(header http.Header, _ []byte) error {
	if strings.TrimSpace(g.cfg.WebhookSecret) == "" {
		return ErrGatewaySignatureInvalid
	}
	got := header.Get("asaas-access-token")
	if got == "" {
		got = header.Get("Asaas-Access-Token")
	}
	if !hmac.Equal([]byte(got), []byte(g.cfg.WebhookSecret)) {
		return ErrGatewaySignatureInvalid
	}
	return nil
}

func (g *AsaasGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		ID      string `json:"id"`
		Event   string `json:"event"`
		Payment struct {
			ID                string  `json:"id"`
			ExternalReference string  `json:"externalReference"`
			BillingType       string  `json:"billingType"`
			Status            string  `json:"status"`
			Value             float64 `json:"value"`
			NetValue          float64 `json:"netValue"`
			RefundedValue     float64 `json:"refundedValue"`
			PaymentDate           string  `json:"paymentDate"`
			ConfirmedDate         string  `json:"confirmedDate"`
			TransactionReceiptURL string  `json:"transactionReceiptUrl"`
			InvoiceURL            string  `json:"invoiceUrl"`
		} `json:"payment"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	chargeID := strings.TrimSpace(payload.Payment.ExternalReference)
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch payload.Event {
	case "PAYMENT_RECEIVED", "PAYMENT_CONFIRMED":
		eventType = GatewayEventPaymentConfirmed
	case "PAYMENT_OVERDUE", "PAYMENT_DUNNING_RECEIVED", "PAYMENT_AWAITING_RISK_ANALYSIS":
		eventType = GatewayEventPaymentPending
	case "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED":
		eventType = GatewayEventPaymentRefunded
	case "PAYMENT_DELETED", "PAYMENT_ANTICIPATED", "PAYMENT_CREATED", "PAYMENT_UPDATED", "PAYMENT_RESTORED":
		eventType = GatewayEventUnknown
	default:
		return nil, ErrGatewayEventNotRecognized
	}

	amountCents := int64(math.Round(payload.Payment.Value * 100))
	var feeCents int64
	if payload.Payment.NetValue > 0 && payload.Payment.Value > payload.Payment.NetValue {
		feeCents = int64(math.Round((payload.Payment.Value - payload.Payment.NetValue) * 100))
	}
	var refundedCents int64
	if eventType == GatewayEventPaymentRefunded {
		if payload.Payment.RefundedValue > 0 {
			refundedCents = int64(math.Round(payload.Payment.RefundedValue * 100))
		} else if payload.Event != "PAYMENT_PARTIALLY_REFUNDED" {
			refundedCents = amountCents
		}
	}

	var paidAt time.Time
	ts := payload.Payment.ConfirmedDate
	if ts == "" {
		ts = payload.Payment.PaymentDate
	}
	if ts != "" {
		paidAt, _ = time.Parse("2006-01-02", ts)
	}
	if paidAt.IsZero() {
		paidAt = time.Now().UTC()
	}

	return &GatewayWebhookEvent{
		EventType:         eventType,
		ExternalEventID:   strings.TrimSpace(payload.ID),
		ChargeID:          chargeID,
		ExternalID:        payload.Payment.ID,
		PSPChargeID:       payload.Payment.ID,
		PaymentMethodUsed: normalizePaymentMethod(payload.Payment.BillingType),
		PaymentStatus:     strings.ToLower(strings.TrimSpace(payload.Payment.Status)),
		AmountCents:       amountCents,
		GatewayFeeCents:   feeCents,
		RefundedCents:     refundedCents,
		PaidAt:            paidAt,
		Provider:          "asaas",
		ReceiptURL:        SafeHTTPSReceiptURL(firstNonEmpty(payload.Payment.TransactionReceiptURL, payload.Payment.InvoiceURL)),
		RawPayload:        body,
	}, nil
}

// FetchPaymentReceipt queries GET /payments/{id} on Asaas for the public
// transaction receipt URL (falling back to invoiceUrl).
func (g *AsaasGateway) FetchPaymentReceipt(ctx context.Context, externalID string) (string, error) {
	id := strings.TrimSpace(externalID)
	if id == "" {
		return "", ErrGatewayChargeNotFound
	}
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/payments/"+url.PathEscape(id), nil, g.headers(false))
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return "", fmt.Errorf("%w: asaas auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("%w: asaas receipt HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	var p struct {
		TransactionReceiptURL string `json:"transactionReceiptUrl"`
		InvoiceURL            string `json:"invoiceUrl"`
	}
	if err := json.Unmarshal(body, &p); err != nil {
		return "", fmt.Errorf("%w: asaas receipt parse failed", ErrPaymentProviderUnavailable)
	}
	return SafeHTTPSReceiptURL(firstNonEmpty(p.TransactionReceiptURL, p.InvoiceURL)), nil
}

func resolveAsaasBillingType(inputMethods, cfgMethods []string) string {
	methods := inputMethods
	if len(methods) == 0 {
		methods = cfgMethods
	}
	if len(methods) != 1 {
		return "UNDEFINED"
	}
	switch normalizePaymentMethod(methods[0]) {
	case "PIX":
		return "PIX"
	case "BOLETO":
		return "BOLETO"
	case "CARD":
		return "CREDIT_CARD"
	default:
		return "UNDEFINED"
	}
}

var asaasIPAllowlist = []string{
	"52.67.12.68",
	"34.197.86.75",
	"18.231.33.221",
	"52.0.68.237",
	"54.207.19.133",
}

func AsaasDefaultAllowedIPs() []string {
	return append([]string(nil), asaasIPAllowlist...)
}

func stringsContains(slice []string, s string) bool {
	for _, v := range slice {
		if strings.TrimSpace(v) == strings.TrimSpace(s) {
			return true
		}
	}
	return false
}
