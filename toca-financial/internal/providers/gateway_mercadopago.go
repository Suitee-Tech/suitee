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
	"strconv"
	"strings"
	"time"
)

const mercadoPagoWebhookMaxSkew = 5 * time.Minute

// MercadoPagoGateway adapts Mercado Pago Checkout Pro + Payments API.
//
// Security (B17):
//   - VerifyWebhookRequest requires x-signature and x-request-id headers (blocks
//     unsigned legacy IPN), checks ±5 min timestamp skew, and builds the
//     official manifest omitting absent keys.
//   - EnrichWebhookEvent fetches GET /v1/payments/{id} and sums fee_details
//     strictly where fee_payer == "collector".
//   - CancelPaymentLink expires preferences via PUT /checkout/preferences/{id}
//     before falling back to PUT /v1/payments/{id} for numeric payment IDs.
type MercadoPagoGateway struct {
	cfg    GatewayConfig
	client *http.Client
	now    func() time.Time
}

func NewMercadoPagoGateway(cfg GatewayConfig) *MercadoPagoGateway {
	base := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if base == "" {
		base = "https://api.mercadopago.com"
	}
	cfg.BaseURL = base
	return &MercadoPagoGateway{
		cfg:    cfg,
		client: newGatewayHTTPClient(cfg, 15*time.Second),
		now:    time.Now,
	}
}

func (g *MercadoPagoGateway) ProviderName() string { return "mercadopago" }

func (g *MercadoPagoGateway) headers(contentType bool) map[string]string {
	h := map[string]string{
		"Authorization": "Bearer " + g.cfg.APIKey,
		"User-Agent":    "Suitee-Financial/1.0",
	}
	if contentType {
		h["Content-Type"] = "application/json"
	}
	return h
}

func (g *MercadoPagoGateway) Ping(ctx context.Context) error {
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/users/me", nil, g.headers(false))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return fmt.Errorf("%w: mercadopago auth HTTP %d", ErrPaymentProviderRejected, resp.StatusCode)
	}
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%w: mercadopago ping HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	return nil
}

func (g *MercadoPagoGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	desc := strings.TrimSpace(in.Description)
	if desc == "" {
		desc = fmt.Sprintf("Cobrança %s", in.ChargeID)
	}
	expAt := in.DueDate.UTC().Add(48 * time.Hour)
	minExp := time.Now().UTC().Add(24 * time.Hour)
	if expAt.Before(minExp) {
		expAt = minExp
	}
	payload := map[string]any{
		"external_reference": in.ChargeID,
		"items": []map[string]any{
			{
				"id":          in.ChargeID,
				"title":       desc,
				"quantity":    1,
				"currency_id": "BRL",
				"unit_price":  float64(in.AmountCents) / 100.0,
			},
		},
		"expires":            true,
		"expiration_date_to": expAt.Format(time.RFC3339),
	}
	if strings.TrimSpace(in.CustomerEmail) != "" {
		payload["payer"] = map[string]string{"email": strings.TrimSpace(in.CustomerEmail)}
	}
	successURL := firstNonEmpty(in.SuccessURL, g.cfg.SuccessURL)
	cancelURL := firstNonEmpty(in.CancelURL, g.cfg.CancelURL)
	if successURL != "" || cancelURL != "" {
		payload["back_urls"] = map[string]string{
			"success": successURL,
			"failure": cancelURL,
			"pending": successURL,
		}
	}
	if strings.TrimSpace(in.NotificationURL) != "" {
		payload["notification_url"] = strings.TrimSpace(in.NotificationURL)
	}
	rawMethods := in.EnabledMethods
	if len(rawMethods) == 0 {
		rawMethods = g.cfg.EnabledMethods
	}
	if len(rawMethods) > 0 {
		allowed := map[string]bool{}
		for _, m := range rawMethods {
			allowed[normalizePaymentMethod(m)] = true
		}
		excluded := make([]map[string]string, 0, 4)
		if !allowed["PIX"] {
			excluded = append(excluded, map[string]string{"id": "bank_transfer"})
		}
		if !allowed["BOLETO"] {
			excluded = append(excluded, map[string]string{"id": "ticket"})
		}
		if !allowed["CARD"] && !allowed["CREDIT_CARD"] {
			excluded = append(excluded, map[string]string{"id": "credit_card"}, map[string]string{"id": "debit_card"})
		}
		if len(excluded) > 0 {
			payload["payment_methods"] = map[string]any{"excluded_payment_types": excluded}
		}
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, http.MethodPost, g.cfg.BaseURL+"/checkout/preferences", bytes.NewReader(raw), g.headers(true))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: mercadopago HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(body))
	}
	var out struct {
		ID               string `json:"id"`
		InitPoint        string `json:"init_point"`
		SandboxInitPoint string `json:"sandbox_init_point"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, fmt.Errorf("%w: mercadopago parse response", ErrPaymentProviderUnavailable)
	}
	linkURL := out.InitPoint
	if strings.EqualFold(g.cfg.Environment, "sandbox") && out.SandboxInitPoint != "" {
		linkURL = out.SandboxInitPoint
	}
	if linkURL == "" {
		return nil, fmt.Errorf("%w: mercadopago missing init_point", ErrPaymentProviderUnavailable)
	}
	return &PaymentLink{
		URL:         linkURL,
		ExternalID:  out.ID,
		PSPOrderID:  out.ID,
		Provider:    "mercadopago",
		ExpiresAt:   expAt,
	}, nil
}

// CancelPaymentLink expires Checkout Pro preferences via PUT /checkout/preferences/{id}
// (PUT /v1/payments/{id} does not invalidate an open preference URL).
func (g *MercadoPagoGateway) CancelPaymentLink(ctx context.Context, externalID string) error {
	externalID = strings.TrimSpace(externalID)
	if externalID == "" {
		return nil
	}
	isNumericPayment := true
	for _, r := range externalID {
		if r < '0' || r > '9' {
			isNumericPayment = false
			break
		}
	}
	var endpoint string
	var body []byte
	if !isNumericPayment {
		endpoint = g.cfg.BaseURL + "/checkout/preferences/" + url.PathEscape(externalID)
		past := g.now().UTC().Add(-time.Hour).Format(time.RFC3339)
		body, _ = json.Marshal(map[string]any{
			"expires":            true,
			"expiration_date_to": past,
		})
	} else {
		endpoint = g.cfg.BaseURL + "/v1/payments/" + url.PathEscape(externalID)
		body, _ = json.Marshal(map[string]any{"status": "cancelled"})
	}
	resp, err := doHTTP(ctx, g.client, http.MethodPut, endpoint, bytes.NewReader(body), g.headers(true))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
		return nil
	}
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	return fmt.Errorf("%w: mercadopago cancel HTTP %d: %s", ErrPaymentProviderRejected, resp.StatusCode, string(raw))
}

func (g *MercadoPagoGateway) VerifyWebhookSignature(header http.Header, body []byte) error {
	return g.VerifyWebhookRequest(header, nil, body)
}

// VerifyWebhookRequest enforces official Mercado Pago v1 manifest HMAC-SHA256
// and rejects unsigned legacy IPNs.
func (g *MercadoPagoGateway) VerifyWebhookRequest(header http.Header, query url.Values, body []byte) error {
	secret := strings.TrimSpace(g.cfg.WebhookSecret)
	if secret == "" {
		return ErrGatewaySignatureInvalid
	}
	sigHdr := strings.TrimSpace(header.Get("x-signature"))
	reqID := strings.TrimSpace(header.Get("x-request-id"))
	if sigHdr == "" || reqID == "" {
		return ErrGatewaySignatureInvalid
	}
	var ts, v1 string
	for _, part := range strings.Split(sigHdr, ",") {
		part = strings.TrimSpace(part)
		if strings.HasPrefix(part, "ts=") {
			ts = strings.TrimPrefix(part, "ts=")
		} else if strings.HasPrefix(part, "v1=") {
			v1 = strings.ToLower(strings.TrimPrefix(part, "v1="))
		}
	}
	if ts == "" || v1 == "" {
		return ErrGatewaySignatureInvalid
	}
	tsInt, err := strconv.ParseInt(ts, 10, 64)
	if err != nil {
		return ErrGatewaySignatureInvalid
	}
	skew := g.now().Sub(time.Unix(tsInt, 0))
	if skew > mercadoPagoWebhookMaxSkew || skew < -mercadoPagoWebhookMaxSkew {
		return ErrGatewaySignatureInvalid
	}

	queryDataID := ""
	if query != nil {
		queryDataID = strings.TrimSpace(query.Get("data.id"))
	}
	bodyDataID := ""
	if len(body) > 0 {
		var tmp struct {
			Data struct {
				ID any `json:"id"`
			} `json:"data"`
		}
		if json.Unmarshal(body, &tmp) == nil && tmp.Data.ID != nil {
			bodyDataID = strings.TrimSpace(fmt.Sprint(tmp.Data.ID))
		}
	}
	// Reject signature-to-payload mismatch when both query and body supply data.id.
	if queryDataID != "" && bodyDataID != "" && !strings.EqualFold(queryDataID, bodyDataID) {
		return ErrGatewaySignatureInvalid
	}
	dataID := queryDataID
	if dataID == "" {
		dataID = bodyDataID
	}
	var manifest strings.Builder
	if dataID != "" {
		manifest.WriteString("id:")
		manifest.WriteString(strings.ToLower(dataID))
		manifest.WriteString(";")
	}
	if reqID != "" {
		manifest.WriteString("request-id:")
		manifest.WriteString(reqID)
		manifest.WriteString(";")
	}
	manifest.WriteString("ts:")
	manifest.WriteString(ts)
	manifest.WriteString(";")

	expected := hmacSHA256Hex([]byte(secret), []byte(manifest.String()))
	if !hmac.Equal([]byte(v1), []byte(expected)) {
		return ErrGatewaySignatureInvalid
	}
	return nil
}

func (g *MercadoPagoGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		ID     any    `json:"id"`
		Type   string `json:"type"`
		Action string `json:"action"`
		Data   struct {
			ID any `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}
	if !strings.EqualFold(payload.Type, "payment") && !strings.HasPrefix(strings.ToLower(payload.Action), "payment.") {
		return nil, ErrGatewayEventNotRecognized
	}
	paymentID := ""
	if payload.Data.ID != nil {
		paymentID = strings.TrimSpace(fmt.Sprint(payload.Data.ID))
	}
	if paymentID == "" {
		return nil, ErrGatewayEventNotRecognized
	}
	evtID := ""
	if payload.ID != nil {
		evtID = strings.TrimSpace(fmt.Sprint(payload.ID))
	}
	return &GatewayWebhookEvent{
		EventType:       GatewayEventUnknown, // populated authoritatively by EnrichWebhookEvent
		ExternalEventID: evtID,
		ExternalID:      paymentID,
		PSPChargeID:     paymentID,
		Provider:        "mercadopago",
		RawPayload:      body,
	}, nil
}

// EnrichWebhookEvent fetches authoritative payment state via GET /v1/payments/{id}
// and computes gateway fees strictly for fee_payer == "collector".
func (g *MercadoPagoGateway) EnrichWebhookEvent(ctx context.Context, evt *GatewayWebhookEvent) (*GatewayWebhookEvent, error) {
	if evt == nil || strings.TrimSpace(evt.ExternalID) == "" {
		return nil, ErrGatewayEventNotRecognized
	}
	resp, err := doHTTP(ctx, g.client, http.MethodGet, g.cfg.BaseURL+"/v1/payments/"+url.PathEscape(evt.ExternalID), nil, g.headers(false))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%w: mercadopago enrich HTTP %d", ErrPaymentProviderUnavailable, resp.StatusCode)
	}
	var p struct {
		ID                 any     `json:"id"`
		ExternalReference  string  `json:"external_reference"`
		Status             string  `json:"status"`
		TransactionAmount  float64 `json:"transaction_amount"`
		PaymentMethodID    string  `json:"payment_method_id"`
		PaymentTypeID      string  `json:"payment_type_id"`
		DateApproved       string  `json:"date_approved"`
		TransactionRefunded float64 `json:"transaction_amount_refunded"`
		FeeDetails         []struct {
			Amount   float64 `json:"amount"`
			FeePayer string  `json:"fee_payer"`
		} `json:"fee_details"`
		PointOfInteraction struct {
			TransactionData struct {
				TicketURL string `json:"ticket_url"`
			} `json:"transaction_data"`
		} `json:"point_of_interaction"`
		TransactionDetails struct {
			ExternalResourceURL string `json:"external_resource_url"`
		} `json:"transaction_details"`
	}
	if err := json.Unmarshal(body, &p); err != nil {
		return nil, fmt.Errorf("%w: mercadopago enrich parse failed", ErrPaymentProviderUnavailable)
	}
	if strings.TrimSpace(p.ExternalReference) == "" {
		return nil, ErrGatewayChargeNotFound
	}
	var feeFloat float64
	for _, fd := range p.FeeDetails {
		if strings.EqualFold(strings.TrimSpace(fd.FeePayer), "collector") {
			feeFloat += fd.Amount
		}
	}
	var eventType GatewayEventType
	switch strings.ToLower(strings.TrimSpace(p.Status)) {
	case "approved":
		eventType = GatewayEventPaymentConfirmed
	case "pending", "in_process", "authorized":
		eventType = GatewayEventPaymentPending
	case "rejected", "cancelled":
		eventType = GatewayEventPaymentFailed
	case "refunded", "charged_back":
		eventType = GatewayEventPaymentRefunded
	default:
		return nil, ErrGatewayEventNotRecognized
	}
	paidAt := time.Now().UTC()
	if p.DateApproved != "" {
		if t, err := time.Parse(time.RFC3339, p.DateApproved); err == nil {
			paidAt = t
		}
	}
	method := normalizePaymentMethod(p.PaymentTypeID)
	if method == "UNKNOWN" {
		method = normalizePaymentMethod(p.PaymentMethodID)
	}
	out := *evt
	out.EventType = eventType
	out.ChargeID = strings.TrimSpace(p.ExternalReference)
	out.PaymentStatus = strings.ToLower(strings.TrimSpace(p.Status))
	out.PaymentMethodUsed = method
	out.AmountCents = int64(math.Round(p.TransactionAmount * 100))
	out.GatewayFeeCents = int64(math.Round(feeFloat * 100))
	out.RefundedCents = int64(math.Round(p.TransactionRefunded * 100))
	if eventType == GatewayEventPaymentRefunded && out.RefundedCents == 0 {
		out.RefundedCents = out.AmountCents
	}
	out.PaidAt = paidAt
	out.ReceiptURL = SafeHTTPSReceiptURL(firstNonEmpty(
		p.PointOfInteraction.TransactionData.TicketURL,
		p.TransactionDetails.ExternalResourceURL,
	))
	return &out, nil
}

// FetchPaymentReceipt queries Mercado Pago GET /v1/payments/{id} for the
// payment voucher URL (ticket_url or external_resource_url).
func (g *MercadoPagoGateway) FetchPaymentReceipt(ctx context.Context, externalID string) (string, error) {
	id := strings.TrimSpace(externalID)
	if id == "" {
		return "", ErrGatewayChargeNotFound
	}
	enriched, err := g.EnrichWebhookEvent(ctx, &GatewayWebhookEvent{ExternalID: id, Provider: "mercadopago"})
	if err != nil {
		return "", err
	}
	return SafeHTTPSReceiptURL(enriched.ReceiptURL), nil
}
