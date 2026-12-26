package provider

import (
	"context"
	"errors"
	"fmt"
	"sync"

	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
)

// Capability advertises which operations a guarantee provider adapter supports.
type Capability string

const (
	CapQuote       Capability = "quote"
	CapPreApprove  Capability = "pre_approve"
	CapApplication Capability = "application"
	CapWebhook     Capability = "webhook"
	CapRenew       Capability = "renew"
	CapCancel      Capability = "cancel"
)

var (
	ErrUnsupported = errors.New("operação não suportada pelo provedor de garantia")
	ErrNotFound    = errors.New("referência externa de garantia não encontrada")
)

type ProviderRef struct {
	ProviderCode string `json:"provider_code"`
	ExternalRef  string `json:"external_ref"`
	SecretRef    string `json:"secret_ref,omitempty"`
}

type QuoteRequest struct {
	IdempotencyKey   string         `json:"idempotency_key"`
	TenantID         string         `json:"tenant_id"`
	DealID           string         `json:"deal_id"`
	Type             guarantee.Type `json:"type"`
	BaseRentCents    int64          `json:"base_rent_cents"`
	PackageCents     int64          `json:"package_cents"`
	TermMonths       int            `json:"term_months"`
	Coverages        []string       `json:"coverages,omitempty"`
	ApplicantSummary map[string]any `json:"applicant_summary,omitempty"`
}

type QuoteResult struct {
	ProviderCode     string `json:"provider_code"`
	ExternalRef      string `json:"external_ref,omitempty"`
	TotalAmountCents int64  `json:"total_amount_cents,omitempty"`
	Installments     int    `json:"installments,omitempty"`
	InstallmentCents int64  `json:"installment_cents,omitempty"`
	PendingManual    bool   `json:"pending_manual"`
	Message          string `json:"message,omitempty"`
}

type PreApproveRequest struct {
	IdempotencyKey string         `json:"idempotency_key"`
	TenantID       string         `json:"tenant_id"`
	DealID         string         `json:"deal_id"`
	Type           guarantee.Type `json:"type"`
	PackageCents   int64          `json:"package_cents"`
	DocumentHash   string         `json:"document_hash,omitempty"`
}

type DecisionResult struct {
	ProviderCode  string                   `json:"provider_code"`
	ExternalRef   string                   `json:"external_ref,omitempty"`
	Status        guarantee.WorkflowStatus `json:"status"`
	PendingManual bool                     `json:"pending_manual"`
	Message       string                   `json:"message,omitempty"`
}

type ApplicationRequest struct {
	IdempotencyKey string              `json:"idempotency_key"`
	TenantID       string              `json:"tenant_id"`
	DealID         string              `json:"deal_id"`
	Guarantee      guarantee.Guarantee `json:"guarantee"`
	SecretRef      string              `json:"secret_ref,omitempty"`
}

type ApplicationResult struct {
	ProviderCode  string                   `json:"provider_code"`
	ExternalRef   string                   `json:"external_ref,omitempty"`
	PolicyOrRef   string                   `json:"policy_or_ref,omitempty"`
	Status        guarantee.WorkflowStatus `json:"status"`
	PendingManual bool                     `json:"pending_manual"`
	Message       string                   `json:"message,omitempty"`
	RawState      map[string]any           `json:"raw_state,omitempty"`
}

type StatusResult struct {
	ProviderCode string                   `json:"provider_code"`
	ExternalRef  string                   `json:"external_ref"`
	Status       guarantee.WorkflowStatus `json:"status"`
	PolicyOrRef  string                   `json:"policy_or_ref,omitempty"`
	ValidFrom    string                   `json:"valid_from,omitempty"`
	ValidUntil   string                   `json:"valid_until,omitempty"`
	Message      string                   `json:"message,omitempty"`
}

type WebhookEvent struct {
	ProviderCode string                   `json:"provider_code"`
	DeliveryID   string                   `json:"delivery_id"`
	ExternalRef  string                   `json:"external_ref"`
	Status       guarantee.WorkflowStatus `json:"status"`
	PolicyOrRef  string                   `json:"policy_or_ref,omitempty"`
	ValidFrom    string                   `json:"valid_from,omitempty"`
	ValidUntil   string                   `json:"valid_until,omitempty"`
	RawState     map[string]any           `json:"raw_state,omitempty"`
}

// GuaranteeProvider abstracts underwriting, quote, issuance, renewal, and
// webhook handling for insurers, digital guarantors, and capitalization issuers.
type GuaranteeProvider interface {
	Code() string
	Capabilities() []Capability
	Quote(ctx context.Context, req QuoteRequest) (QuoteResult, error)
	PreApprove(ctx context.Context, req PreApproveRequest) (DecisionResult, error)
	SubmitApplication(ctx context.Context, req ApplicationRequest) (ApplicationResult, error)
	GetStatus(ctx context.Context, ref ProviderRef) (StatusResult, error)
	Cancel(ctx context.Context, ref ProviderRef, reason string) error
	Renew(ctx context.Context, ref ProviderRef, validUntil string) (ApplicationResult, error)
	VerifyAndParseWebhook(ctx context.Context, headers map[string]string, body []byte) (WebhookEvent, error)
}

// ManualGuaranteeProvider is the Phase 1 default adapter. It performs no
// external HTTP calls so operators manage quotes, analysis, and policy issuance
// manually inside the Esteira Digital.
type ManualGuaranteeProvider struct{}

func (ManualGuaranteeProvider) Code() string { return "manual" }
func (ManualGuaranteeProvider) Capabilities() []Capability {
	return []Capability{CapQuote, CapPreApprove, CapApplication, CapRenew, CapCancel}
}

func (ManualGuaranteeProvider) Quote(context.Context, QuoteRequest) (QuoteResult, error) {
	return QuoteResult{
		ProviderCode:  "manual",
		PendingManual: true,
		Message:       "Cotação em modo manual: informe os valores da seguradora/garantidora na esteira.",
	}, nil
}

func (ManualGuaranteeProvider) PreApprove(context.Context, PreApproveRequest) (DecisionResult, error) {
	return DecisionResult{
		ProviderCode:  "manual",
		Status:        guarantee.StatusEmAnaliseRisco,
		PendingManual: true,
		Message:       "Pré-análise encaminhada para revisão manual.",
	}, nil
}

func (ManualGuaranteeProvider) SubmitApplication(context.Context, ApplicationRequest) (ApplicationResult, error) {
	return ApplicationResult{
		ProviderCode:  "manual",
		Status:        guarantee.StatusEmAnaliseRisco,
		PendingManual: true,
		Message:       "Solicitação registrada em modo manual. Conduza a análise e registre aprovação/recusa na esteira.",
	}, nil
}

func (ManualGuaranteeProvider) GetStatus(_ context.Context, ref ProviderRef) (StatusResult, error) {
	return StatusResult{
		ProviderCode: "manual",
		ExternalRef:  ref.ExternalRef,
		Status:       guarantee.StatusEmAnaliseRisco,
		Message:      "Status atualizado manualmente na esteira.",
	}, nil
}

func (ManualGuaranteeProvider) Cancel(context.Context, ProviderRef, string) error { return nil }

func (ManualGuaranteeProvider) Renew(_ context.Context, ref ProviderRef, _ string) (ApplicationResult, error) {
	return ApplicationResult{
		ProviderCode:  "manual",
		ExternalRef:   ref.ExternalRef,
		Status:        guarantee.StatusEmAnaliseRisco,
		PendingManual: true,
		Message:       "Renovação registrada em modo manual.",
	}, nil
}

func (ManualGuaranteeProvider) VerifyAndParseWebhook(context.Context, map[string]string, []byte) (WebhookEvent, error) {
	return WebhookEvent{}, fmt.Errorf("%w: modo manual não recebe webhooks", ErrUnsupported)
}

// Registry maps provider codes to registered adapters, always falling back to
// ManualGuaranteeProvider so unconfigured integrations never block the Esteira.
type Registry struct {
	mu        sync.RWMutex
	providers map[string]GuaranteeProvider
	fallback  GuaranteeProvider
}

func NewRegistry(adapters ...GuaranteeProvider) *Registry {
	manual := ManualGuaranteeProvider{}
	r := &Registry{
		providers: map[string]GuaranteeProvider{manual.Code(): manual},
		fallback:  manual,
	}
	for _, adapter := range adapters {
		if adapter == nil {
			continue
		}
		r.providers[guarantee.NormalizeCode(adapter.Code())] = adapter
	}
	return r
}

func (r *Registry) Resolve(code string) GuaranteeProvider {
	if r == nil {
		return ManualGuaranteeProvider{}
	}
	key := guarantee.NormalizeCode(code)
	r.mu.RLock()
	p, ok := r.providers[key]
	r.mu.RUnlock()
	if ok {
		return p
	}
	return r.fallback
}

func (r *Registry) Register(adapter GuaranteeProvider) {
	if r == nil || adapter == nil {
		return
	}
	r.mu.Lock()
	r.providers[guarantee.NormalizeCode(adapter.Code())] = adapter
	r.mu.Unlock()
}
