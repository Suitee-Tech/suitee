// Package providers — payment_gateway.go
//
// Unified PaymentGateway contracts, optional capability interfaces, shared
// HMAC/SSRF HTTP helpers, and ProviderRegistry factory wiring for all 7
// supported adapters (asaas, abacatepay, stripe, pagarme, mercadopago,
// generic, sandbox).
package providers

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/config"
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

type GatewayEventType string

const (
	GatewayEventPaymentConfirmed GatewayEventType = "payment.confirmed"
	GatewayEventPaymentFailed    GatewayEventType = "payment.failed"
	GatewayEventPaymentRefunded  GatewayEventType = "payment.refunded"
	GatewayEventPaymentPending   GatewayEventType = "payment.pending"
	GatewayEventUnknown          GatewayEventType = "unknown"
)

// GatewayWebhookEvent is the normalized event parsed from any PSP payload.
type GatewayWebhookEvent struct {
	EventType          GatewayEventType `json:"event_type"`
	ExternalEventID    string           `json:"external_event_id,omitempty"`
	ChargeID           string           `json:"charge_id"`
	ExternalID         string           `json:"external_id"`
	ProviderTenantID   string           `json:"provider_tenant_id,omitempty"`
	PaymentMethodUsed  string           `json:"payment_method_used,omitempty"`
	PaymentStatus      string           `json:"payment_status,omitempty"`
	AmountCents        int64            `json:"amount_cents"`
	GatewayFeeCents    int64            `json:"gateway_fee_cents,omitempty"`
	RefundedCents      int64            `json:"refunded_cents,omitempty"`
	FailureReason      string           `json:"failure_reason,omitempty"`
	PaidAt             time.Time        `json:"paid_at"`
	Provider           string           `json:"provider"`
	PSPOrderID         string           `json:"psp_order_id,omitempty"`
	PSPChargeID        string           `json:"psp_charge_id,omitempty"`
	PSPSessionID       string           `json:"psp_session_id,omitempty"`
	PSPPaymentIntentID string           `json:"psp_payment_intent_id,omitempty"`
	ReceiptURL         string           `json:"receipt_url,omitempty"`
	IsSimulated        bool             `json:"is_simulated,omitempty"`
	RawPayload         []byte           `json:"-"`
}

// ── Interface principal & interfaces opcionais ───────────────────────────────

type PaymentGateway interface {
	PaymentProvider
	ProviderName() string
	VerifyWebhookSignature(header http.Header, body []byte) error
	ParseWebhookEvent(body []byte) (*GatewayWebhookEvent, error)
}

// WebhookRequestVerifier receives query parameters alongside headers and raw
// body (required for Mercado Pago x-signature manifest validation).
type WebhookRequestVerifier interface {
	VerifyWebhookRequest(header http.Header, query url.Values, body []byte) error
}

// WebhookEnricher fetches authoritative payment details from the PSP API when
// the webhook payload only carries an identifier (e.g. Mercado Pago).
type WebhookEnricher interface {
	EnrichWebhookEvent(ctx context.Context, evt *GatewayWebhookEvent) (*GatewayWebhookEvent, error)
}

// GatewayPinger verifies API credentials against a lightweight read endpoint.
type GatewayPinger interface {
	Ping(ctx context.Context) error
}

// PaymentCanceler cancels/expires an open payment link or charge at the PSP.
type PaymentCanceler interface {
	CancelPaymentLink(ctx context.Context, externalID string) error
}

// PaymentRefunder issues a full or partial refund at the PSP.
type PaymentRefunder interface {
	RefundPayment(ctx context.Context, externalID string, amountCents int64, reason string) error
}

// PaymentLinkReconciler checks whether a payment already exists at the PSP
// for the given charge_id before creating a duplicate.
type PaymentLinkReconciler interface {
	FindPaymentByExternalRef(ctx context.Context, chargeID string) (*PaymentLink, error)
}

// PaymentReceiptFetcher queries the PSP API on demand for the public
// receipt/voucher URL of a confirmed payment.
type PaymentReceiptFetcher interface {
	FetchPaymentReceipt(ctx context.Context, externalID string) (string, error)
}

// SafeHTTPSReceiptURL returns raw trimmed if and only if it is a valid
// https:// URL with a host and no embedded credentials.
func SafeHTTPSReceiptURL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	u, err := url.Parse(s)
	if err != nil || !strings.EqualFold(u.Scheme, "https") || u.Host == "" || u.User != nil {
		return ""
	}
	return s
}

// CustomerResolver looks up or creates the payer customer record at the PSP.
type CustomerResolver interface {
	EnsureCustomer(ctx context.Context, in PaymentLinkInput) (string, error)
}

// ── Configuração ─────────────────────────────────────────────────────────────

type GatewayConfig struct {
	Provider            string
	Environment         string // sandbox | production
	APIKey              string
	WebhookSecret       string
	AllowedIPs          []string
	BaseURL             string
	WebhookHeader       string
	WebhookSigEncoding  string // hex | base64
	WebhookSigAlgo      string // sha256 | sha1
	EnabledMethods      []string
	SuccessURL          string
	CancelURL           string
	AbacatePayPublicKey string
	SandboxFrontendURL  string
	SandboxTokenKey     []byte
	HTTPClient          *http.Client
}

func GatewayConfigFromEnv() GatewayConfig {
	cfg := GatewayConfig{
		Provider:            strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_PROVIDER"))),
		Environment:         strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_ENVIRONMENT"))),
		APIKey:              os.Getenv("PAYMENT_GATEWAY_API_KEY"),
		WebhookSecret:       os.Getenv("PAYMENT_GATEWAY_WEBHOOK_SECRET"),
		BaseURL:             os.Getenv("PAYMENT_GATEWAY_BASE_URL"),
		WebhookHeader:       os.Getenv("PAYMENT_GATEWAY_WEBHOOK_HEADER"),
		WebhookSigEncoding:  strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_WEBHOOK_SIG_ENCODING"))),
		WebhookSigAlgo:      strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_WEBHOOK_SIG_ALGO"))),
		SuccessURL:          os.Getenv("PAYMENT_GATEWAY_SUCCESS_URL"),
		CancelURL:           os.Getenv("PAYMENT_GATEWAY_CANCEL_URL"),
		AbacatePayPublicKey: strings.TrimSpace(os.Getenv("ABACATEPAY_WEBHOOK_PUBLIC_KEY")),
		SandboxFrontendURL:  strings.TrimRight(os.Getenv("PUBLIC_FRONTEND_URL"), "/"),
	}
	if cfg.WebhookHeader == "" {
		cfg.WebhookHeader = "X-Gateway-Signature"
	}
	if cfg.WebhookSigEncoding == "" {
		cfg.WebhookSigEncoding = "hex"
	}
	if cfg.WebhookSigAlgo == "" {
		cfg.WebhookSigAlgo = "sha256"
	}
	for _, ip := range strings.Split(os.Getenv("PAYMENT_GATEWAY_WEBHOOK_ALLOWED_IPS"), ",") {
		if t := strings.TrimSpace(ip); t != "" {
			cfg.AllowedIPs = append(cfg.AllowedIPs, t)
		}
	}
	if cfg.Provider == "" {
		if old := strings.ToLower(strings.TrimSpace(os.Getenv("PAYMENT_PROVIDER"))); old != "" {
			cfg.Provider = old
		}
	}
	return cfg
}

// DefaultRegistry returns a ProviderRegistry wired with all 7 Phase 3 adapters.
func DefaultRegistry() *ProviderRegistry {
	reg := NewProviderRegistry()
	catalog := make(map[string]ProviderCapabilities, len(DefaultCatalog()))
	for _, cap := range DefaultCatalog() {
		catalog[cap.Provider] = cap
	}
	reg.Register(catalog["asaas"], func(cfg GatewayConfig) (PaymentGateway, error) {
		if strings.TrimSpace(cfg.APIKey) == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para asaas")
		}
		return NewAsaasGateway(cfg), nil
	})
	reg.Register(catalog["abacatepay"], func(cfg GatewayConfig) (PaymentGateway, error) {
		if strings.TrimSpace(cfg.APIKey) == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para abacatepay")
		}
		return NewAbacatePayGateway(cfg), nil
	})
	reg.Register(catalog["stripe"], func(cfg GatewayConfig) (PaymentGateway, error) {
		if strings.TrimSpace(cfg.APIKey) == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para stripe")
		}
		return NewStripeGateway(cfg), nil
	})
	reg.Register(catalog["pagarme"], func(cfg GatewayConfig) (PaymentGateway, error) {
		if strings.TrimSpace(cfg.APIKey) == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para pagarme")
		}
		return NewPagarmeGateway(cfg), nil
	})
	reg.Register(catalog["mercadopago"], func(cfg GatewayConfig) (PaymentGateway, error) {
		if strings.TrimSpace(cfg.APIKey) == "" {
			return nil, fmt.Errorf("PAYMENT_GATEWAY_API_KEY obrigatório para mercadopago")
		}
		return NewMercadoPagoGateway(cfg), nil
	})
	reg.Register(catalog["generic"], func(cfg GatewayConfig) (PaymentGateway, error) {
		return NewGenericGateway(cfg), nil
	})
	reg.Register(catalog["sandbox"], func(cfg GatewayConfig) (PaymentGateway, error) {
		return NewSandboxGatewayWithConfig(cfg), nil
	})
	return reg
}

func NewPaymentGatewayFromEnv() (PaymentGateway, error) {
	return NewPaymentGatewayFromConfig(GatewayConfigFromEnv())
}

func NewPaymentGatewayFromConfig(cfg GatewayConfig) (PaymentGateway, error) {
	provider := strings.ToLower(strings.TrimSpace(cfg.Provider))
	if provider == "" {
		return nil, nil
	}
	return DefaultRegistry().Build(cfg)
}

// ── Helpers HTTP & HMAC compartilhados ───────────────────────────────────────

func newGatewayHTTPClient(cfg GatewayConfig, timeout time.Duration) *http.Client {
	if cfg.HTTPClient != nil {
		return cfg.HTTPClient
	}
	if timeout <= 0 {
		timeout = 12 * time.Second
	}
	// Apply SSRF-hardened dialer + no redirects whenever running in production
	// environment OR in a release runtime (so sandbox / draft pings cannot probe
	// private networks or IMDS in production). Local httptest runs with
	// non-release APP_ENV and empty/sandbox Environment.
	release := strings.EqualFold(cfg.Environment, "production") || config.IsReleaseEnv(os.Getenv("APP_ENV"), os.Getenv("APP_MODE"))
	if release {
		return NewSSRFProtectedHTTPClient(timeout, true, nil)
	}
	return &http.Client{
		Timeout: timeout,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func hmacSHA256Hex(secret, payload []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

func hmacSHA256Base64(secret, payload []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func hmacSHA1Hex(secret, payload []byte) string {
	mac := hmac.New(sha1.New, secret)
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

func verifyHMACHeader(header http.Header, body []byte, secret, headerName string) error {
	return verifyHMACHeaderWithOpts(header, body, secret, headerName, "hex", "sha256")
}

func verifyHMACHeaderWithOpts(header http.Header, body []byte, secret, headerName, encoding, algo string) error {
	if strings.TrimSpace(secret) == "" {
		return ErrGatewaySignatureInvalid
	}
	if strings.TrimSpace(headerName) == "" {
		headerName = "X-Gateway-Signature"
	}
	raw := strings.TrimSpace(header.Get(headerName))
	if raw == "" {
		return ErrGatewaySignatureInvalid
	}
	algo = strings.ToLower(strings.TrimSpace(algo))
	encoding = strings.ToLower(strings.TrimSpace(encoding))
	if algo == "" {
		algo = "sha256"
	}
	if encoding == "" {
		encoding = "hex"
	}
	sig := raw
	sig = strings.TrimPrefix(sig, "sha256=")
	sig = strings.TrimPrefix(sig, "sha256hex=")
	sig = strings.TrimPrefix(sig, "sha1=")

	var expected string
	switch algo {
	case "sha256":
		if encoding == "base64" {
			expected = hmacSHA256Base64([]byte(secret), body)
		} else {
			expected = hmacSHA256Hex([]byte(secret), body)
			sig = strings.ToLower(sig)
		}
	case "sha1":
		if encoding == "base64" {
			return ErrGatewaySignatureInvalid
		}
		expected = hmacSHA1Hex([]byte(secret), body)
		sig = strings.ToLower(sig)
	default:
		return ErrGatewaySignatureInvalid
	}
	if !hmac.Equal([]byte(sig), []byte(expected)) {
		return ErrGatewaySignatureInvalid
	}
	return nil
}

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

func onlyDigitsStr(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func normalizePaymentMethod(raw string) string {
	m := strings.ToUpper(strings.TrimSpace(raw))
	switch m {
	case "PIX", "QR_CODE":
		return "PIX"
	case "BOLETO", "BANK_SLIP":
		return "BOLETO"
	case "CARD", "CREDIT_CARD", "DEBIT_CARD", "CARTAO":
		return "CARD"
	default:
		if m == "" {
			return "UNKNOWN"
		}
		return m
	}
}
