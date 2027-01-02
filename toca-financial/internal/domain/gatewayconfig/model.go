package gatewayconfig

import (
	"errors"
	"time"
)

var (
	ErrNotFound                 = errors.New("payment gateway configuration not found")
	ErrAlreadyExists            = errors.New("payment gateway configuration already exists for provider and environment")
	ErrInvalidStateTransition   = errors.New("invalid payment gateway status transition")
	ErrRevisionConflict         = errors.New("payment gateway configuration was modified concurrently")
	ErrCryptoKeyMissing         = errors.New("PAYMENT_GATEWAY_CREDENTIALS_ENC_KEY not configured")
	ErrCryptoEnvelopeInvalid    = errors.New("payment gateway ciphertext envelope is invalid")
	ErrSecretRequired           = errors.New("webhook_secret is required")
	ErrAPIKeyRequired           = errors.New("api_key is required")
	ErrKeyEnvironmentMismatch   = errors.New("api_key prefix does not match configured environment")
	ErrSandboxInProductionEnv   = errors.New("sandbox provider cannot be used in production environment")
	ErrNotTested                = errors.New("gateway connection must be tested successfully before activation")
	ErrOverrideReasonRequired   = errors.New("override reason of at least 15 characters is required")
	ErrInvalidGraceHours        = errors.New("grace_hours must be between 0 and 72")
	ErrRotationInProgress       = errors.New("previous webhook key grace window is still active; pass force=true to replace")
	ErrSHA1NotAllowedForAdapter = errors.New("sha1 signature algorithm is only permitted for pagarme")
)

type Status string

const (
	StatusDraft       Status = "draft"
	StatusActive      Status = "active"
	StatusWebhookOnly Status = "webhook_only"
	StatusDisabled    Status = "disabled"
)

type Environment string

const (
	EnvSandbox    Environment = "sandbox"
	EnvProduction Environment = "production"
)

type FeeBearer string

const (
	FeeBearerAgency FeeBearer = "agency"
	FeeBearerOwner  FeeBearer = "owner"
	FeeBearerPayer  FeeBearer = "payer"
)

type SettlementReleasePolicy string

const (
	SettlementOnReceived  SettlementReleasePolicy = "on_received"
	SettlementOnConfirmed SettlementReleasePolicy = "on_confirmed"
)

// Config represents one row in financial.tenant_payment_gateways.
// Encrypted fields and webhook key hashes are internal-only and must never be
// serialized in HTTP responses or logs.
type Config struct {
	ID                                string
	TenantID                          string
	Provider                          string
	Environment                       Environment
	Status                            Status
	IsDefault                         bool
	WebhookKeyHash                    string
	WebhookKeyEnc                     string
	WebhookKeyLast6                   string
	PreviousWebhookKeyHash            string
	PreviousWebhookKeyExpiresAt       *time.Time
	APIKeyEnc                         string
	APIKeyLast4                       string
	WebhookSecretEnc                  string
	HasWebhookSecret                  bool
	WebhookHeader                     string
	WebhookSigEncoding                string // hex | base64
	WebhookSigAlgo                    string // sha256 | sha1
	AllowedIPs                        []string
	EnabledMethods                    []string
	GatewayFeeBearer                  FeeBearer
	SettlementReleasePolicy           SettlementReleasePolicy
	AutoCancelOnManualPay             bool
	AutoCancelOnEdit                  bool
	BaseURLOverride                   string
	SuccessURL                        string
	CancelURL                         string
	KeyVersion                        int
	Revision                          int
	SandboxAllowed                    bool
	LastTestedAt                      *time.Time
	LastTestOK                        *bool
	LastTestError                     string
	SandboxValidatedAt                *time.Time
	DuplicateTestPassedAt             *time.Time
	InvalidSigTestPassedAt            *time.Time
	LastSimulatedAt                   *time.Time
	LastWebhookAt                     *time.Time
	LastWebhookStatus                 string
	ProductionChecklistOverrideBy     string
	ProductionChecklistOverrideAt     *time.Time
	ProductionChecklistOverrideReason string
	LGPDDPAAcceptedAt                 *time.Time
	IntlTransferAckAt                 *time.Time
	ToSVersion                        string
	CreatedBy                         string
	UpdatedBy                         string
	CreatedAt                         time.Time
	UpdatedAt                         time.Time
	DeletedAt                         *time.Time
}

// Readiness summarizes the 5-item "Pronto para Produção" checklist.
type Readiness struct {
	Ready   bool     `json:"ready"`
	Missing []string `json:"missing"`
}

// EvaluateReadiness computes the server-side production readiness checklist.
func (c *Config) EvaluateReadiness() Readiness {
	missing := make([]string, 0, 5)
	if c.LastTestOK == nil || !*c.LastTestOK {
		missing = append(missing, "connection_test")
	}
	if !c.HasWebhookSecret {
		missing = append(missing, "webhook_secret")
	}
	if c.SandboxValidatedAt == nil {
		missing = append(missing, "sandbox_cycle")
	}
	if c.DuplicateTestPassedAt == nil {
		missing = append(missing, "idempotency_test")
	}
	if c.InvalidSigTestPassedAt == nil {
		missing = append(missing, "invalid_signature_test")
	}
	return Readiness{Ready: len(missing) == 0, Missing: missing}
}

// MaskedConfig is the safe HTTP projection returned to authorized callers.
// Full WebhookURL is populated only when the caller holds finance:manage_gateway.
type MaskedConfig struct {
	ID                                string                  `json:"id"`
	Provider                          string                  `json:"provider"`
	Environment                       Environment             `json:"environment"`
	Status                            Status                  `json:"status"`
	IsDefault                         bool                    `json:"is_default"`
	WebhookURL                        string                  `json:"webhook_url"`
	WebhookKeyLast6                   string                  `json:"webhook_key_last6,omitempty"`
	PreviousWebhookKeyExpiresAt       *time.Time              `json:"previous_webhook_key_expires_at,omitempty"`
	APIKeyLast4                       string                  `json:"api_key_last4,omitempty"`
	HasWebhookSecret                  bool                    `json:"has_webhook_secret"`
	WebhookHeader                     string                  `json:"webhook_header,omitempty"`
	WebhookSigEncoding                string                  `json:"webhook_sig_encoding"`
	WebhookSigAlgo                    string                  `json:"webhook_sig_algo"`
	AllowedIPs                        []string                `json:"allowed_ips"`
	EnabledMethods                    []string                `json:"enabled_methods"`
	GatewayFeeBearer                  FeeBearer               `json:"gateway_fee_bearer"`
	SettlementReleasePolicy           SettlementReleasePolicy `json:"settlement_release_policy"`
	AutoCancelOnManualPay             bool                    `json:"auto_cancel_on_manual_pay"`
	AutoCancelOnEdit                  bool                    `json:"auto_cancel_on_edit"`
	BaseURLOverride                   string                  `json:"base_url_override,omitempty"`
	SuccessURL                        string                  `json:"success_url,omitempty"`
	CancelURL                         string                  `json:"cancel_url,omitempty"`
	KeyVersion                        int                     `json:"key_version"`
	Revision                          int                     `json:"revision"`
	SandboxAllowed                    bool                    `json:"sandbox_allowed"`
	LastTestedAt                      *time.Time              `json:"last_tested_at,omitempty"`
	LastTestOK                        *bool                   `json:"last_test_ok,omitempty"`
	LastTestError                     string                  `json:"last_test_error,omitempty"`
	SandboxValidatedAt                *time.Time              `json:"sandbox_validated_at,omitempty"`
	DuplicateTestPassedAt             *time.Time              `json:"duplicate_test_passed_at,omitempty"`
	InvalidSigTestPassedAt            *time.Time              `json:"invalid_sig_test_passed_at,omitempty"`
	LastSimulatedAt                   *time.Time              `json:"last_simulated_at,omitempty"`
	LastWebhookAt                     *time.Time              `json:"last_webhook_at,omitempty"`
	LastWebhookStatus                 string                  `json:"last_webhook_status,omitempty"`
	ProductionChecklistOverrideBy     string                  `json:"production_checklist_override_by,omitempty"`
	ProductionChecklistOverrideAt     *time.Time              `json:"production_checklist_override_at,omitempty"`
	ProductionChecklistOverrideReason string                  `json:"production_checklist_override_reason,omitempty"`
	LGPDDPAAcceptedAt                 *time.Time              `json:"lgpd_dpa_accepted_at,omitempty"`
	IntlTransferAckAt                 *time.Time              `json:"intl_transfer_ack_at,omitempty"`
	ToSVersion                        string                  `json:"tos_version,omitempty"`
	Readiness                         Readiness               `json:"readiness"`
	UpdatedAt                         time.Time               `json:"updated_at"`
}

// ToMasked converts a Config into its safe API representation.
// If revealFullWebhookURL is false (caller only has finance:read), the URL
// masks the webhook key down to its last 6 characters.
func (c *Config) ToMasked(baseURL, plainWebhookKey string, revealFullWebhookURL bool) MaskedConfig {
	allowed := c.AllowedIPs
	if allowed == nil {
		allowed = []string{}
	}
	methods := c.EnabledMethods
	if methods == nil {
		methods = []string{}
	}
	webhookURL := ""
	if baseURL != "" {
		if revealFullWebhookURL && plainWebhookKey != "" {
			webhookURL = baseURL + "/webhooks/payment/" + plainWebhookKey
		} else if c.WebhookKeyLast6 != "" {
			webhookURL = baseURL + "/webhooks/payment/••••" + c.WebhookKeyLast6
		}
	}
	return MaskedConfig{
		ID:                                c.ID,
		Provider:                          c.Provider,
		Environment:                       c.Environment,
		Status:                            c.Status,
		IsDefault:                         c.IsDefault,
		WebhookURL:                        webhookURL,
		WebhookKeyLast6:                   c.WebhookKeyLast6,
		PreviousWebhookKeyExpiresAt:       c.PreviousWebhookKeyExpiresAt,
		APIKeyLast4:                       c.APIKeyLast4,
		HasWebhookSecret:                  c.HasWebhookSecret,
		WebhookHeader:                     c.WebhookHeader,
		WebhookSigEncoding:                c.WebhookSigEncoding,
		WebhookSigAlgo:                    c.WebhookSigAlgo,
		AllowedIPs:                        append([]string(nil), allowed...),
		EnabledMethods:                    append([]string(nil), methods...),
		GatewayFeeBearer:                  c.GatewayFeeBearer,
		SettlementReleasePolicy:           c.SettlementReleasePolicy,
		AutoCancelOnManualPay:             c.AutoCancelOnManualPay,
		AutoCancelOnEdit:                  c.AutoCancelOnEdit,
		BaseURLOverride:                   c.BaseURLOverride,
		SuccessURL:                        c.SuccessURL,
		CancelURL:                         c.CancelURL,
		KeyVersion:                        c.KeyVersion,
		Revision:                          c.Revision,
		SandboxAllowed:                    c.SandboxAllowed,
		LastTestedAt:                      c.LastTestedAt,
		LastTestOK:                        c.LastTestOK,
		LastTestError:                     c.LastTestError,
		SandboxValidatedAt:                c.SandboxValidatedAt,
		DuplicateTestPassedAt:             c.DuplicateTestPassedAt,
		InvalidSigTestPassedAt:            c.InvalidSigTestPassedAt,
		LastSimulatedAt:                   c.LastSimulatedAt,
		LastWebhookAt:                     c.LastWebhookAt,
		LastWebhookStatus:                 c.LastWebhookStatus,
		ProductionChecklistOverrideBy:     c.ProductionChecklistOverrideBy,
		ProductionChecklistOverrideAt:     c.ProductionChecklistOverrideAt,
		ProductionChecklistOverrideReason: c.ProductionChecklistOverrideReason,
		LGPDDPAAcceptedAt:                 c.LGPDDPAAcceptedAt,
		IntlTransferAckAt:                 c.IntlTransferAckAt,
		ToSVersion:                        c.ToSVersion,
		Readiness:                         c.EvaluateReadiness(),
		UpdatedAt:                         c.UpdatedAt,
	}
}

// ValidateStatusTransition enforces Section 4.1 state machine rules.
func ValidateStatusTransition(from, to Status) error {
	if from == to {
		return nil
	}
	switch from {
	case StatusDraft:
		if to == StatusActive || to == StatusDisabled {
			return nil
		}
	case StatusActive:
		if to == StatusWebhookOnly || to == StatusDisabled {
			return nil
		}
	case StatusWebhookOnly:
		if to == StatusActive || to == StatusDisabled {
			return nil
		}
	case StatusDisabled:
		if to == StatusDraft || to == StatusActive {
			return nil
		}
	}
	return ErrInvalidStateTransition
}

// Rotation records an append-only credential/lifecycle change.
type Rotation struct {
	ID              string
	TenantID        string
	GatewayConfigID string
	Revision        int
	ChangeType      string
	KeyVersion      int
	APIKeyLast4     string
	ActorID         string
	StepUpVerified  bool
	Note            string
	CreatedAt       time.Time
}
