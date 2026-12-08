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
	"strings"
	"time"
)

// AsaasGateway adapta o gateway Asaas (asaas.com) à interface PaymentGateway.
//
// Documentação Asaas: https://docs.asaas.com/reference
//
// Variáveis de ambiente:
//   PAYMENT_GATEWAY_PROVIDER=asaas
//   PAYMENT_GATEWAY_API_KEY=<access_token Asaas>
//   PAYMENT_GATEWAY_WEBHOOK_SECRET=<token configurado no painel Asaas>
//   PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS=<IPs do Asaas, opcional>
//
// O campo "externalReference" do Asaas é preenchido com o ChargeID interno
// (toca-financial) para que o webhook possa correlacionar o evento.
type AsaasGateway struct {
	cfg    GatewayConfig
	client *http.Client
}

func NewAsaasGateway(cfg GatewayConfig) *AsaasGateway {
	base := cfg.BaseURL
	if base == "" {
		base = "https://api.asaas.com/v3"
	}
	cfg.BaseURL = base
	return &AsaasGateway{
		cfg:    cfg,
		client: &http.Client{Timeout: 15 * time.Second},
	}
}

func (g *AsaasGateway) ProviderName() string { return "asaas" }

// CreatePaymentLink cria uma cobrança Pix/boleto via Asaas e retorna o link.
func (g *AsaasGateway) CreatePaymentLink(ctx context.Context, in PaymentLinkInput) (*PaymentLink, error) {
	payload := map[string]any{
		"customer":          in.CustomerEmail, // Asaas aceita e-mail como customer em modo simplificado
		"billingType":       "UNDEFINED",       // Asaas escolhe o método preferido (pix/boleto/cartão)
		"value":             float64(in.AmountCents) / 100.0,
		"dueDate":           in.DueDate.Format("2006-01-02"),
		"description":       fmt.Sprintf("Cobrança %s", in.ChargeID),
		"externalReference": in.ChargeID, // correlação com toca-financial
		"postalService":     false,
	}
	raw, _ := json.Marshal(payload)
	resp, err := doHTTP(ctx, g.client, "POST",
		g.cfg.BaseURL+"/payments",
		bytes.NewReader(raw),
		map[string]string{
			"access_token": g.cfg.APIKey,
			"Content-Type": "application/json",
			"User-Agent":   "Suitee-Financial/1.0",
		},
	)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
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
	url := out.InvoiceURL
	if url == "" {
		url = out.BankSlipURL
	}
	due := in.DueDate.Add(48 * time.Hour) // Asaas não informa expiração; link expira 2 dias após vencimento
	return &PaymentLink{
		URL:        url,
		ExternalID: out.ID,
		Provider:   "asaas",
		ExpiresAt:  due,
	}, nil
}

// VerifyWebhookSignature verifica o token de autenticidade do Asaas.
// O Asaas envia o access_token configurado no painel no header "asaas-access-token".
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

// ParseWebhookEvent mapeia o payload do Asaas para GatewayWebhookEvent.
// Referência: https://docs.asaas.com/reference/tipos-de-webhooks
func (g *AsaasGateway) ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error) {
	var payload struct {
		Event   string `json:"event"`
		Payment struct {
			ID                string  `json:"id"`
			ExternalReference string  `json:"externalReference"`
			Value             float64 `json:"value"`
			PaymentDate       string  `json:"paymentDate"`
			ConfirmedDate     string  `json:"confirmedDate"`
		} `json:"payment"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, ErrGatewayEventNotRecognized
	}

	chargeID := payload.Payment.ExternalReference
	if chargeID == "" {
		return nil, ErrGatewayChargeNotFound
	}

	var eventType GatewayEventType
	switch payload.Event {
	case "PAYMENT_RECEIVED", "PAYMENT_CONFIRMED":
		eventType = GatewayEventPaymentConfirmed
	case "PAYMENT_OVERDUE", "PAYMENT_DUNNING_RECEIVED":
		eventType = GatewayEventPaymentPending
	case "PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED":
		eventType = GatewayEventPaymentRefunded
	case "PAYMENT_DELETED", "PAYMENT_ANTICIPATED", "PAYMENT_CREATED", "PAYMENT_UPDATED":
		eventType = GatewayEventUnknown
	default:
		return nil, ErrGatewayEventNotRecognized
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
		EventType:   eventType,
		ChargeID:    chargeID,
		ExternalID:  payload.Payment.ID,
		AmountCents: int64(math.Round(payload.Payment.Value * 100)),
		PaidAt:      paidAt,
		Provider:    "asaas",
		RawPayload:  body,
	}, nil
}

// asaasIPAllowlist lista os IPs conhecidos do Asaas para whitelist opcional.
// Fonte: https://docs.asaas.com/reference/webhooks — atualizar periodicamente.
var asaasIPAllowlist = []string{
	"52.67.12.68",
	"34.197.86.75",
	"18.231.33.221",
	"52.0.68.237",
	"54.207.19.133",
}

// AsaasDefaultAllowedIPs retorna a lista padrão de IPs do Asaas.
func AsaasDefaultAllowedIPs() []string {
	return append([]string(nil), asaasIPAllowlist...)
}

// stringsContains verifica se slice contém s.
func stringsContains(slice []string, s string) bool {
	for _, v := range slice {
		if strings.TrimSpace(v) == strings.TrimSpace(s) {
			return true
		}
	}
	return false
}
