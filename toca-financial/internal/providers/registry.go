package providers

import (
	"fmt"
	"strings"
)

// ProviderCapabilities declares what each PSP adapter supports so the UI
// wizard, pre-emission payer validator, and cancellation flows adapt
// automatically without hardcoding provider names across layers.
type ProviderCapabilities struct {
	Provider               string           `json:"provider"`
	DisplayName            string           `json:"display_name"`
	SupportsPix            bool             `json:"supports_pix"`
	SupportsBoleto         bool             `json:"supports_boleto"`
	SupportsCard           bool             `json:"supports_card"`
	SupportsPaymentLink    bool             `json:"supports_payment_link"`
	SupportsCancel         bool             `json:"supports_cancel"`
	SupportsRefund         bool             `json:"supports_refund"`
	SupportsPing           bool             `json:"supports_ping"`
	SupportsRecurringPix   bool             `json:"supports_recurring_pix"`
	RequiresCustomerDoc    bool             `json:"requires_customer_doc"`
	RequiresCustomerPhone  bool             `json:"requires_customer_phone"`
	RequiresCustomerEmail  bool             `json:"requires_customer_email"`
	RequiresIntlAck        bool             `json:"requires_intl_ack"`
	WebhookSignatureMode   string           `json:"webhook_signature_mode"` // token | secret_and_pubkey_b64 | stripe_v1 | basic_or_hmac_sha1 | mp_manifest_v1 | hmac_configurable | hmac_hex
	DefaultWebhookHeader   string           `json:"default_webhook_header"`
	SupportedWebhookEvents []string         `json:"supported_webhook_events"`
	MinAmountCents         map[string]int64 `json:"min_amount_cents,omitempty"`
	SuggestedAllowedIPs    []string         `json:"suggested_allowed_ips,omitempty"`
	MaxWebhooksNote        string           `json:"max_webhooks_note,omitempty"`
}

// ProviderFactory builds a PaymentGateway instance for a resolved tenant config.
type ProviderFactory func(cfg GatewayConfig) (PaymentGateway, error)

type registryEntry struct {
	factory      ProviderFactory
	capabilities ProviderCapabilities
}

// ProviderRegistry maps provider keys to factories and capabilities.
type ProviderRegistry struct {
	entries map[string]registryEntry
}

func NewProviderRegistry() *ProviderRegistry {
	return &ProviderRegistry{entries: make(map[string]registryEntry)}
}

func (r *ProviderRegistry) Register(cap ProviderCapabilities, factory ProviderFactory) {
	key := strings.ToLower(strings.TrimSpace(cap.Provider))
	cap.Provider = key
	r.entries[key] = registryEntry{factory: factory, capabilities: cap}
}

func (r *ProviderRegistry) Build(cfg GatewayConfig) (PaymentGateway, error) {
	key := strings.ToLower(strings.TrimSpace(cfg.Provider))
	entry, ok := r.entries[key]
	if !ok {
		return nil, fmt.Errorf("%w: %q", ErrGatewayProviderUnknown, cfg.Provider)
	}
	return entry.factory(cfg)
}

func (r *ProviderRegistry) Capabilities(provider string) (ProviderCapabilities, bool) {
	entry, ok := r.entries[strings.ToLower(strings.TrimSpace(provider))]
	return entry.capabilities, ok
}

func (r *ProviderRegistry) Catalog() []ProviderCapabilities {
	order := []string{"asaas", "abacatepay", "stripe", "pagarme", "mercadopago", "generic", "sandbox"}
	out := make([]ProviderCapabilities, 0, len(r.entries))
	seen := make(map[string]bool, len(r.entries))
	for _, k := range order {
		if entry, ok := r.entries[k]; ok {
			out = append(out, entry.capabilities)
			seen[k] = true
		}
	}
	for k, entry := range r.entries {
		if !seen[k] {
			out = append(out, entry.capabilities)
		}
	}
	return out
}

// DefaultCatalog returns the built-in capability catalog for all 7 Phase 3
// providers (factories for pagarme/mercadopago are registered in Phase 3).
func DefaultCatalog() []ProviderCapabilities {
	return []ProviderCapabilities{
		{
			Provider:               "asaas",
			DisplayName:            "Asaas (PIX / Boleto / Cartão)",
			SupportsPix:            true,
			SupportsBoleto:         true,
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         true,
			SupportsRefund:         false, // PaymentRefunder ainda não implementado no adaptador
			SupportsPing:           true,
			RequiresCustomerDoc:    true,
			RequiresCustomerEmail:  true,
			WebhookSignatureMode:   "token",
			DefaultWebhookHeader:   "asaas-access-token",
			SupportedWebhookEvents: []string{"PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_OVERDUE", "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_DELETED", "PAYMENT_RESTORED"},
			MinAmountCents:         map[string]int64{"PIX": 500, "BOLETO": 500, "CARD": 500},
			SuggestedAllowedIPs:    AsaasDefaultAllowedIPs(),
			MaxWebhooksNote:        "Limite de até 10 webhooks cadastrados por conta Asaas; access_token deve ter 32–255 caracteres.",
		},
		{
			Provider:               "abacatepay",
			DisplayName:            "AbacatePay (PIX / Cartão)",
			SupportsPix:            true,
			SupportsBoleto:         false, // v1 billing/create; boleto exige migração para v2
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         false, // API v1 não expõe cancelamento de billing em aberto
			SupportsRefund:         false,
			SupportsPing:           true,
			RequiresCustomerDoc:    true,
			RequiresCustomerPhone:  true,
			RequiresCustomerEmail:  true,
			WebhookSignatureMode:   "secret_and_pubkey_b64",
			DefaultWebhookHeader:   "X-Webhook-Secret",
			SupportedWebhookEvents: []string{"billing.paid", "billing.failed", "billing.expired", "billing.refunded"},
			MinAmountCents:         map[string]int64{"PIX": 100, "CARD": 100},
		},
		{
			Provider:               "stripe",
			DisplayName:            "Stripe (Cartão / PIX)",
			SupportsPix:            true,
			SupportsBoleto:         false,
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         true,
			SupportsRefund:         false, // PaymentRefunder ainda não implementado no adaptador
			SupportsPing:           true,
			RequiresCustomerEmail:  false,
			RequiresIntlAck:        true,
			WebhookSignatureMode:   "stripe_v1",
			DefaultWebhookHeader:   "Stripe-Signature",
			SupportedWebhookEvents: []string{"checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "payment_intent.succeeded", "payment_intent.payment_failed", "charge.refunded"},
		},
		{
			Provider:               "pagarme",
			DisplayName:            "Pagar.me v5 (PIX / Boleto / Cartão)",
			SupportsPix:            true,
			SupportsBoleto:         true,
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         true,
			SupportsRefund:         false, // PaymentRefunder ainda não implementado no adaptador
			SupportsPing:           true,
			RequiresCustomerDoc:    true,
			RequiresCustomerPhone:  true,
			RequiresCustomerEmail:  true,
			WebhookSignatureMode:   "basic_or_hmac_sha1",
			DefaultWebhookHeader:   "Authorization",
			SupportedWebhookEvents: []string{"order.paid", "charge.paid", "order.payment_failed", "charge.payment_failed", "charge.refunded"},
		},
		{
			Provider:               "mercadopago",
			DisplayName:            "Mercado Pago (PIX / Boleto / Cartão)",
			SupportsPix:            true,
			SupportsBoleto:         true,
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         true,
			SupportsRefund:         false, // PaymentRefunder ainda não implementado no adaptador
			SupportsPing:           true,
			RequiresCustomerEmail:  true,
			WebhookSignatureMode:   "mp_manifest_v1",
			DefaultWebhookHeader:   "x-signature",
			SupportedWebhookEvents: []string{"payment"},
		},
		{
			Provider:               "generic",
			DisplayName:            "Gateway Genérico (Webhook customizado)",
			SupportsPaymentLink:    false,
			SupportsCancel:         false,
			SupportsRefund:         false,
			SupportsPing:           false,
			WebhookSignatureMode:   "hmac_configurable",
			DefaultWebhookHeader:   "X-Gateway-Signature",
			SupportedWebhookEvents: []string{"payment.confirmed", "payment.failed", "payment.refunded", "payment.pending"},
		},
		{
			Provider:               "sandbox",
			DisplayName:            "Simulador Interno Suitee (Sem valor real)",
			SupportsPix:            true,
			SupportsBoleto:         true,
			SupportsCard:           true,
			SupportsPaymentLink:    true,
			SupportsCancel:         true,
			SupportsRefund:         true,
			SupportsPing:           true,
			WebhookSignatureMode:   "hmac_hex",
			DefaultWebhookHeader:   "X-Gateway-Signature",
			SupportedWebhookEvents: []string{"payment.confirmed", "payment.failed", "payment.refunded", "payment.pending"},
		},
	}
}

// ValidateKeyPrefix checks provider key prefixes against the target environment.
func ValidateKeyPrefix(provider, environment, apiKey string) error {
	p := strings.ToLower(strings.TrimSpace(provider))
	env := strings.ToLower(strings.TrimSpace(environment))
	key := strings.TrimSpace(apiKey)
	if key == "" {
		return nil
	}
	switch p {
	case "stripe":
		if env == "sandbox" && strings.HasPrefix(key, "sk_live_") {
			return fmt.Errorf("%w: chave sk_live_ não permitida em sandbox", ErrGatewayProviderUnknown)
		}
		if env == "production" && strings.HasPrefix(key, "sk_test_") {
			return fmt.Errorf("%w: chave sk_test_ não permitida em production", ErrGatewayProviderUnknown)
		}
	case "pagarme":
		if env == "sandbox" && strings.HasPrefix(key, "sk_live_") {
			return fmt.Errorf("%w: chave sk_live_ não permitida em sandbox", ErrGatewayProviderUnknown)
		}
		if env == "production" && strings.HasPrefix(key, "sk_test_") {
			return fmt.Errorf("%w: chave sk_test_ não permitida em production", ErrGatewayProviderUnknown)
		}
	case "mercadopago":
		if env == "production" && strings.HasPrefix(key, "TEST-") {
			return fmt.Errorf("%w: chave TEST- não permitida em production", ErrGatewayProviderUnknown)
		}
	}
	return nil
}
