package charge

import (
	"context"
	"errors"
	"time"
)

// ErrChargeAlreadyExists is returned by Create when an upstream-event-driven
// insert collides with the partial unique index on (tenant_id, source_event_id).
// Callers should treat this as a benign no-op — the charge already landed
// from a previous broker delivery.
var ErrChargeAlreadyExists = errors.New("charge already exists for this source_event_id")

// ErrChargeInvalidTransition is returned by MarkPaidWithLock when the row is
// in a terminal non-PAID state (CANCELLED, etc.) and cannot be settled.
// Callers should log and surface to the operator — the row needs manual
// intervention before any further automated settlement attempt.
var ErrChargeInvalidTransition = errors.New("charge cannot transition to PAID from current status")

// ErrChargeAlreadyPaid is returned by service operations that cannot run
// on a paid charge (e.g. Cancel). Handlers map this to 409 Conflict — the
// caller's intent is well-formed but the current state forbids it.
var ErrChargeAlreadyPaid = errors.New("charge is already paid")

// ErrChargeAlreadyCancelled is returned by service operations that would
// be a no-op on an already-cancelled charge (e.g. Cancel). Handlers map
// this to 409 Conflict.
var ErrChargeAlreadyCancelled = errors.New("charge is already cancelled")

// ErrChargeNotFound is returned by service Get/Update paths when the
// repository finds no row for the given id under the tenant. Handlers
// map this to 404.
var ErrChargeNotFound = errors.New("charge not found")

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type SearchFilter struct {
	ContractID     string
	ReferenceMonth string
	Status         string

	PartyIDs []string

	CustomerID   string
	CustomerName string
	DealID       string

	MinAmount *float64
	MaxAmount *float64

	DueFrom  *time.Time
	DueTo    *time.Time
	PaidFrom *time.Time
	PaidTo   *time.Time

	PaymentMethod string

	Limit  int64
	Offset int64
}

type RepositoryInterface interface {
	Create(ctx context.Context, c *Charge) error
	GetByID(ctx context.Context, tenantID, id string) (*Charge, error)
	// GetBySourceEventID returns the charge that was materialized from the
	// given upstream event, if any. Used by handlers that need to read back
	// the existing row after Create returned ErrChargeAlreadyExists.
	GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*Charge, error)
	Update(ctx context.Context, c *Charge) error
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	// ListByLeadIDs lista charges onde leadIDs ∩ (lead_id ∪ owner_id) é
	// não-vazio. Entry point para o portal cliente (#460) — tenant vê
	// charges onde é o lead pagador (lead_id), owner vê charges das
	// propriedades que tem repasse (owner_id). Lista vazia devolve vazio
	// imediatamente para evitar SELECT WHERE FALSE.
	ListByLeadIDs(ctx context.Context, tenantID string, leadIDs []string, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	Search(ctx context.Context, tenantID string, filter SearchFilter) ([]*Charge, int64, error)
	ListOverdue(ctx context.Context, tenantID string) ([]*Charge, error)
	BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status Status) error
	ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*Charge, error)
	ListPendingPastDue(ctx context.Context, tenantID string) ([]*Charge, error)
	ListDistinctTenantIDs(ctx context.Context) ([]string, error)
	ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*Charge, error)
	AgingReport(ctx context.Context, tenantID string) ([]AgingBucket, error)
	GetDelinquencyStats(ctx context.Context, tenantID string) (*DelinquencyStats, error)
	// ListPendingNeedsReconcile returns PENDING charges that have not been
	// reconciled with Abacate Pay inside the last sinceMinutes window.
	// Implements the polling-side half of cross-path idempotency with the
	// billing.paid webhook: when the webhook touches a charge, the next
	// reconcile tick skips it instead of double-applying MarkPaid.
	// sinceMinutes <= 0 falls back to a 60-minute default at the SQL layer.
	// Limits to batchLimit rows so a single tick can't fan out unboundedly.
	ListPendingNeedsReconcile(ctx context.Context, tenantID string, sinceMinutes int, batchLimit int64) ([]*Charge, error)
	// TouchReconciledAt stamps last_reconciled_at = NOW() on the charge.
	// Called by both the webhook path (after MarkPaid via checkout id) and
	// the polling path (at the end of each charge iteration) to declare
	// "this charge's state was just verified against Abacate".
	TouchReconciledAt(ctx context.Context, tenantID, chargeID string) error
}

// AgingBucket represents a group of overdue charges by age range
type AgingBucket struct {
	Label     string  `json:"label"`
	MinDays   int     `json:"min_days"`
	MaxDays   int     `json:"max_days"`
	Count     int     `json:"count"`
	TotalDebt float64 `json:"total_debt"`
}

// DelinquencyStats represents dashboard KPIs for delinquency management
type DelinquencyStats struct {
	TotalOverdue       int     `json:"total_overdue"`
	TotalDebtAmount    float64 `json:"total_debt_amount"`
	AverageDebtAmount  float64 `json:"average_debt_amount"`
	AverageDaysOverdue float64 `json:"average_days_overdue"`
	ActiveCollections  int     `json:"active_collections"`
	RecoveryRate       float64 `json:"recovery_rate"`
}
