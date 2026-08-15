package services

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/events/contracts"
)

// ContractFinancialsInput is the resolved input passed across the
// chained contract.signed sub-handlers. The raw event payload is parsed
// once at the entry point and the dates are normalised so each handler
// can stay focused on its own write side-effects.
type ContractFinancialsInput struct {
	EventID      string
	Payload      *contracts.ContractSignedEventPayload
	StartDate    time.Time
	EndDate      time.Time
	CrossCompany *CrossCompanySettlement
	// CommissionPlan is allocated by the event adapter and populated by the
	// broker step after cross-company adjustments. The pointer lets the payout
	// step consume the exact same resolved rules despite this input being passed
	// by value through the chain.
	CommissionPlan *ResolvedCommissionPlan
}

// CrossCompanySettlement is populated by the cross-company chain step and
// consumed by payout orchestration in the same contract.signed execution.
// Keeping it on a shared pointer preserves the information across handlers
// even though ContractFinancialsInput itself is passed by value.
//
// OwnerAmountCents is the owner-company commission share in integer cents.
// OwnerPercentage/ClosingPercentage/RoyaltyPercentage/RoyaltyBaseMode carry
// the partnership context so the broker step can fold it into the PlanHash
// and keep preview and materialisation fingerprints identical.
type CrossCompanySettlement struct {
	PartnershipID     string
	RecipientTenant   string
	OwnerPercentage   float64
	ClosingPercentage float64
	OwnerAmountCents  int64
	RoyaltyPercentage float64
	RoyaltyBaseMode   string
}

// ContractFinancialsHandler is the per-step interface the chained
// contract.signed pipeline composes. Each implementation MUST be
// self-contained on its own dependency surface so a unit test can mock
// just the relevant repositories.
type ContractFinancialsHandler interface {
	Handle(ctx context.Context, in ContractFinancialsInput) error
}

// BestEffortError marks an error returned by a sub-handler step that the
// caller MUST NOT treat as fail-fast. The chained handler unwraps these
// and routes them to audit/metrics so operators can backfill, instead of
// silently swallowing log.Warn entries (the failure mode behind #697).
//
// Phase identifies the sub-handler step that failed (e.g.
// "rental_aggregate", "commission_entity", "cross_company") so the
// downstream alerting can route accordingly.
type BestEffortError struct {
	Phase string
	Err   error
}

func (e *BestEffortError) Error() string {
	if e == nil {
		return ""
	}
	return fmt.Sprintf("best-effort failure in %s: %v", e.Phase, e.Err)
}

func (e *BestEffortError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

// AsBestEffort returns the typed BestEffortError if err is or wraps one.
// Mirrors errors.As ergonomics without forcing callers to declare a
// temporary variable.
func AsBestEffort(err error) (*BestEffortError, bool) {
	var be *BestEffortError
	if errors.As(err, &be) {
		return be, true
	}
	return nil, false
}
