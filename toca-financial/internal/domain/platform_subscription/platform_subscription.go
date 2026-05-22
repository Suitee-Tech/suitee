// Package platform_subscription models the agency's (tenant's) subscription to
// a Toca platform plan, billed via Abacate Pay. The status is tracked for an
// in-app warning banner only — it never gates access to the platform.
package platform_subscription

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusPending   Status = "PENDING"
	StatusActive    Status = "ACTIVE"
	StatusPastDue   Status = "PAST_DUE"
	StatusCancelled Status = "CANCELLED"
	StatusExpired   Status = "EXPIRED"
)

// FromAbacateStatus maps an Abacate Pay subscription status to the local one.
// A FAILED Abacate subscription (payment failure) becomes PAST_DUE locally.
func FromAbacateStatus(abacateStatus string) Status {
	switch abacateStatus {
	case "ACTIVE":
		return StatusActive
	case "CANCELLED":
		return StatusCancelled
	case "EXPIRED":
		return StatusExpired
	case "FAILED":
		return StatusPastDue
	default:
		return StatusPending
	}
}

// NeedsAttention reports whether the status warrants the soft-warning banner.
func (s Status) NeedsAttention() bool {
	return s == StatusPastDue || s == StatusCancelled || s == StatusExpired
}

// PlatformSubscription is one tenant's Toca platform plan subscription.
type PlatformSubscription struct {
	ID                    string     `json:"id"`
	TenantID              string     `json:"tenant_id"`
	PlanTier              string     `json:"plan_tier"`
	PlanName              string     `json:"plan_name"`
	AmountCents           int64      `json:"amount_cents"`
	Cycle                 string     `json:"cycle"`
	ExternalID            string     `json:"external_id"`
	AbacateSubscriptionID string     `json:"abacate_subscription_id,omitempty"`
	AbacateCustomerID     string     `json:"abacate_customer_id,omitempty"`
	Status                Status     `json:"status"`
	LastSyncedAt          *time.Time `json:"last_synced_at,omitempty"`
	CreatedAt             time.Time  `json:"created_at"`
	UpdatedAt             time.Time  `json:"updated_at"`
}

// New builds a PENDING platform subscription.
func New(tenantID, planTier, planName string, amountCents int64, cycle string) (*PlatformSubscription, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	if planTier == "" {
		return nil, errors.New("plan_tier is required")
	}
	now := time.Now()
	return &PlatformSubscription{
		ID:          uuid.New().String(),
		TenantID:    tenantID,
		PlanTier:    planTier,
		PlanName:    planName,
		AmountCents: amountCents,
		Cycle:       cycle,
		ExternalID:  "toca-platform-sub-" + uuid.New().String(),
		Status:      StatusPending,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

// ApplyAbacateStatus refreshes the tracked status from a synced Abacate status.
func (p *PlatformSubscription) ApplyAbacateStatus(abacateStatus string) {
	now := time.Now()
	p.Status = FromAbacateStatus(abacateStatus)
	p.LastSyncedAt = &now
	p.UpdatedAt = now
}
