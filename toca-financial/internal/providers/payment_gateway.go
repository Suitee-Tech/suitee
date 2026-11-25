// Package providers — payment_gateway.go
//
// Gateway de Pagamento Configurável pelo Host
// =============================================
// Este arquivo define a interface unificada (PaymentGateway) e o factory
// NewPaymentGatewayFromEnv que instancia o provedor correto a partir das
// variáveis de ambiente. O host que hospeda a plataforma escolhe o gateway
// setando PAYMENT_GATEWAY_PROVIDER.
//
// Provedores suportados:
//   - asaas      — Asaas (pix/boleto BR)
//   - stripe     — Stripe (cartão/pix internacional)
//   - abacatepay — AbacatePay (pix BR, já usado na assinatura SaaS)
//   - generic    — Webhook-only: espera confirmação via POST /webhooks/payment
//   - sandbox    — Determinístico, sem rede (padrão quando vazio)
//
// Fluxo geral:
//   1. Plataforma cria cobrança → ChargeService.GeneratePaymentLink
//      → PaymentGateway.CreatePaymentLink → retorna URL ao frontend
//   2. Pagador conclui no provedor → provedor chama POST /webhooks/payment
//   3. PaymentWebhookHandler verifica assinatura (HMAC/IP) e chama
//      ChargeService.MarkPaidByGateway → emite charge.paid
//
// Variáveis de ambiente (ver .env.example para descrição completa):
//
//   PAYMENT_GATEWAY_PROVIDER      asaas | stripe | abacatepay | generic | sandbox
//   PAYMENT_GATEWAY_API_KEY       chave de API do provedor escolhido
//   PAYMENT_GATEWAY_WEBHOOK_SECRET segredo HMAC para verificação do webhook
//   PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS IPs autorizados (vírgula-separados)
//   PAYMENT_GATEWAY_BASE_URL      (opcional) override da URL base do provedor
//   PAYMENT_GATEWAY_WEBHOOK_HEADER nome do header de assinatura (default: X-Gateway-Signature)
package providers

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// ── Erros canônicos ─────────────────────────────────────────────────────────

var (
	ErrGatewayProviderUnknown    = errors.New("payment gateway provider unknown or not configured")
	ErrGatewaySignatureInvalid   = errors.New("payment gateway webhook signature invalid")
	ErrGatewayIPNotAllowed       = errors.New("payment gateway webhook source IP not allowed")
	ErrGatewayChargeNotFound     = errors.New("payment gateway charge not found in webhook payload")
	ErrGatewayEventNotRecognized = errors.New("payment gateway webhook event type not recognized")
)

// ── Tipos canônicos do webhook ───────────────────────────────────────────────

// GatewayEventType classifica o evento recebido no webhook.
type GatewayEventType string

const (
	GatewayEventPaymentConfirmed GatewayEventType = "payment.confirmed"
	GatewayEventPaymentFailed    GatewayEventType = "payment.failed"
	GatewayEventPaymentRefunded  GatewayEventType = "payment.refunded"
	GatewayEventPaymentPending   GatewayEventType = "payment.pending"
	GatewayEventUnknown          GatewayEventType = "unknown"
)

// GatewayWebhookEvent é o evento normalizado extraído do payload raw do provedor.
// Cada adaptador mapeia seu formato proprietário para esta struct.
type GatewayWebhookEvent struct {
	// EventType é o tipo canônico do evento.
	EventType GatewayEventType `json:"event_type"`
	// ChargeID é o ID interno da cobrança na plataforma (toca-financial).
	// O adaptador deve extraí-lo do campo que o provedor ecoa de volta.
	ChargeID string `json:"charge_id"`
	// ExternalID é o ID do pagamento no provedor.
	ExternalID string `json:"external_id"`
	// AmountCents é o valor pago em centavos (pode ser parcial).
	AmountCents int64 `json:"amount_cents"`
	// PaidAt é o instante em que o provedor confirmou o pagamento.
	PaidAt time.Time `json:"paid_at"`
	// Provider identifica o gateway que enviou o evento.
	Provider string `json:"provider"`
	// RawPayload contém o body original para auditoria e reprocessamento.
	RawPayload []byte `json:"-"`
}

// ── Interface principal ──────────────────────────────────────────────────────

// PaymentGateway é a interface unificada que todos os adaptadores satisfazem.
// Estende PaymentProvider (CreatePaymentLink) com suporte a webhook.
type PaymentGateway interface {
	PaymentProvider

	// ProviderName retorna o nome do provedor (asaas, stripe, etc.).
	ProviderName() string

	// VerifyWebhookSignature valida a assinatura do payload recebido.
	// Retorna ErrGatewaySignatureInvalid se inválida.
	VerifyWebhookSignature(header http.Header, body []byte) error

	// ParseWebhookEvent extrai o evento normalizado do payload raw.
	// Retorna ErrGatewayEventNotRecognized se o tipo não for reconhecido.
	ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error)
}

// ── Factory ──────────────────────────────────────────────────────────────────

// GatewayConfig agrupa as configurações lidas do ambiente.
type GatewayConfig struct {
	Provider       string
	APIKey         string
	WebhookSecret  string
	AllowedIPs     []string
	BaseURL        string
	WebhookHeader  string
	SuccessURL     string
	CancelURL      string
}

// GatewayConfigFromEnv lê GatewayConfig das variáveis de ambiente padrão.
func GatewayConfigFromEnv() GatewayConfig {
	cfg := GatewayConfig{
		Provider:      strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_PROVIDER"))),
		APIKey:        os.Getenv("PAYMENT_GATEWAY_API_KEY"),
		WebhookSecret: os.Getenv("PAYMENT_GATEWAY_WEBHOOK_SECRET"),
		BaseURL:       os.Getenv("PAYMENT_GATEWAY_BASE_URL"),
		WebhookHeader: os.Getenv("PAYMENT_GATEWAY_WEBHOOK_HEADER"),
		SuccessURL:    os.Getenv("PAYMENT_GATEWAY_SUCCESS_URL"),
		CancelURL:     os.Getenv("PAYMENT_GATEWAY_CANCEL_URL"),
	}
	if cfg.SuccessURL == "" {
		cfg.SuccessURL = "https://app.placeholder.com/payment/success"
	}
	if cfg.CancelURL == "" {
		cfg.CancelURL = "https://app.placeholder.com/payment/cancel"
	}
	if cfg.WebhookHeader == "" {
		cfg.WebhookHeader = "X-Gateway-Signature"
	}
	for _, ip := range strings.Split(os.Getenv("PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS"), ",") {
		if t := strings.TrimSpace(ip); t != "" {
			cfg.AllowedIPs = append(cfg.AllowedIPs, t)
		}
	}
	// Retrocompatibilidade: PAYMENT_PROVIDER=sandbox (valor antigo)
	if cfg.Provider == "" {
		if old := strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_PROVIDER"))); old != "" {
			cfg.Provider = old
		}
	}
	return cfg
}

// NewPaymentGatewayFromEnv instancia o PaymentGateway correto com base nas
// variáveis de ambiente. Retorna (nil, nil) quando nenhum provider está
// configurado — o ChargeService responde 409 nesse caso.
func NewPaymentGatewayFromEnv() (PaymentGateway, error) {
	cfg := GatewayConfigFromEnv()
	return NewPaymentGatewayFromConfig(cfg)
}

// NewPaymentGatewayFromConfig instancia o PaymentGateway a partir de uma
// GatewayConfig explícita. Útil para testes.
func NewPaymentGatewayFromConfig(cfg GatewayConfig) (PaymentGateway, error) {
	switch cfg.Provider {
	case "sandbox", "":
		if cfg.Provider == "sandbox" {
			return NewSandboxGateway(), nil
		}
		return nil, nil // sem provider — endpoint responde 409

	case "asaas":
		if cfg.APIKey == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para asaas")
		}
		return NewAsaasGateway(cfg), nil

	case "stripe":
		if cfg.APIKey == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para stripe")
		}
		return NewStripeGateway(cfg), nil

	case "abacatepay":
		if cfg.APIKey == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para abacatepay")
		}
		return NewAbacatePayGateway(cfg), nil

	case "generic":
		return NewGenericGateway(cfg), nil

	default:
		return nil, fmt.Errorf("%w: %q", ErrGatewayProviderUnknown, cfg.Provider)
	}
}

// ── Helpers HMAC compartilhados ──────────────────────────────────────────────

// hmacSHA256Hex computa HMAC-SHA256 e devolve hex string.
func hmacSHA256Hex(secret, payload []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

// verifyHMACHeader extrai e verifica o valor do header de assinatura.
// Aceita tanto "sha256=<hex>" quanto "<hex>" puro.
func verifyHMACHeader(header http.Header, body []byte, secret, headerName string) error {
	if secret == "" {
		return nil // sem secret configurado — confia na rede (allowlist de IP)
	}
	raw := header.Get(headerName)
	if raw == "" {
		return ErrGatewaySignatureInvalid
	}
	sig := strings.TrimPrefix(raw, "sha256=")
	sig = strings.TrimPrefix(sig, "sha256hex=")
	expected := hmacSHA256Hex([]byte(secret), body)
	if !hmac.Equal([]byte(sig), []byte(expected)) {
		return ErrGatewaySignatureInvalid
	}
	return nil
}

// doHTTP é um helper interno mínimo para os adaptadores que fazem chamadas REST.
func doHTTP(ctx context.Context, client *http.Client, method, url string, body io.Reader, headers map[string]string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, url, body)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrPaymentProviderUnavailable, err)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrPaymentProviderUnavailable, err)
	}
	return res, nil
}
