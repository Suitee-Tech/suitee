package bureau

import (
	"context"
	"sync"

	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
)

// Outcome is the only credit-policy signal safe to derive for external views.
type Outcome string

const (
	OutcomeClear   Outcome = "CLEAR"
	OutcomeReview  Outcome = "REVIEW"
	OutcomeDenied  Outcome = "DENIED"
	OutcomePending Outcome = "PENDING_MANUAL"
)

type QueryRequest struct {
	IdempotencyKey string `json:"idempotency_key"`
	TenantID       string `json:"tenant_id"`
	DealID         string `json:"deal_id"`
	PartyID        string `json:"party_id"`
	Document       string `json:"document"` // CPF or CNPJ; never logged
	SecretRef      string `json:"secret_ref,omitempty"`
}

// BureauResult splits internal underwriting details (NEVER exposed in the
// client portal) from the normalized Outcome.
type BureauResult struct {
	BureauCode        string         `json:"bureau_code"`
	ExternalRef       string         `json:"external_ref,omitempty"`
	Outcome           Outcome        `json:"outcome"`
	Score             *int           `json:"score,omitempty"`
	RestrictionsCount *int           `json:"restrictions_count,omitempty"`
	SummaryInternal   string         `json:"summary_internal,omitempty"`
	PendingManual     bool           `json:"pending_manual"`
	RawInternal       map[string]any `json:"raw_internal,omitempty"`
}

// CreditBureauProvider decouples credit-bureau queries (Serasa, Boa Vista, SPC)
// from guarantee product providers so FIADOR/CAUCAO deals can run checks too.
type CreditBureauProvider interface {
	Code() string
	Query(ctx context.Context, req QueryRequest) (BureauResult, error)
}

type ManualBureauProvider struct{}

func (ManualBureauProvider) Code() string { return "manual" }

func (ManualBureauProvider) Query(context.Context, QueryRequest) (BureauResult, error) {
	return BureauResult{
		BureauCode:      "manual",
		Outcome:         OutcomePending,
		PendingManual:   true,
		SummaryInternal: "Consulta de bureau em modo manual: registre o score/parecer na aba Análise.",
	}, nil
}

type Registry struct {
	mu       sync.RWMutex
	bureaus  map[string]CreditBureauProvider
	fallback CreditBureauProvider
}

func NewRegistry(adapters ...CreditBureauProvider) *Registry {
	manual := ManualBureauProvider{}
	r := &Registry{
		bureaus:  map[string]CreditBureauProvider{manual.Code(): manual},
		fallback: manual,
	}
	for _, a := range adapters {
		if a == nil {
			continue
		}
		r.bureaus[guarantee.NormalizeCode(a.Code())] = a
	}
	return r
}

func (r *Registry) Resolve(code string) CreditBureauProvider {
	if r == nil {
		return ManualBureauProvider{}
	}
	key := guarantee.NormalizeCode(code)
	r.mu.RLock()
	b, ok := r.bureaus[key]
	r.mu.RUnlock()
	if ok {
		return b
	}
	return r.fallback
}
