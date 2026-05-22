package distribution

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

type Cadence string

const (
	CadenceMonthly   Cadence = "MONTHLY"
	CadenceQuarterly Cadence = "QUARTERLY"
)

// RoyaltyAgreement is a recurring obligation of the agency to a franchisor. The
// distribution scheduler emits a Distribution each period. Phase 5 supports a
// fixed amount; percentage-of-revenue royalties are a later addition.
type RoyaltyAgreement struct {
	ID             string     `json:"id"`
	TenantID       string     `json:"tenant_id"`
	FranchisorName string     `json:"franchisor_name"`
	FranchisorID   string     `json:"franchisor_id,omitempty"`
	AmountCents    int64      `json:"amount_cents"`
	Cadence        Cadence    `json:"cadence"`
	Active         bool       `json:"active"`
	NextRunAt      time.Time  `json:"next_run_at"`
	LastRunAt      *time.Time `json:"last_run_at,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

// NewRoyaltyAgreement builds an active recurring royalty agreement.
func NewRoyaltyAgreement(tenantID, franchisorName, franchisorID string, amountCents int64, cadence Cadence, firstRunAt time.Time) (*RoyaltyAgreement, error) {
	if tenantID == "" || franchisorName == "" {
		return nil, errors.New("tenant_id and franchisor_name are required")
	}
	if amountCents <= 0 {
		return nil, errors.New("amount_cents must be greater than zero")
	}
	if cadence != CadenceMonthly && cadence != CadenceQuarterly {
		return nil, errors.New("cadence must be MONTHLY or QUARTERLY")
	}
	if firstRunAt.IsZero() {
		firstRunAt = time.Now()
	}
	now := time.Now()
	return &RoyaltyAgreement{
		ID:             uuid.New().String(),
		TenantID:       tenantID,
		FranchisorName: franchisorName,
		FranchisorID:   franchisorID,
		AmountCents:    amountCents,
		Cadence:        cadence,
		Active:         true,
		NextRunAt:      firstRunAt,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (a *RoyaltyAgreement) monthsPerPeriod() int {
	if a.Cadence == CadenceQuarterly {
		return 3
	}
	return 1
}

// Advance records a run and moves NextRunAt forward by one cadence period.
func (a *RoyaltyAgreement) Advance() {
	now := time.Now()
	a.LastRunAt = &now
	a.NextRunAt = a.NextRunAt.AddDate(0, a.monthsPerPeriod(), 0)
	a.UpdatedAt = now
}

// Deactivate stops the agreement from generating further distributions.
func (a *RoyaltyAgreement) Deactivate() {
	a.Active = false
	a.UpdatedAt = time.Now()
}
