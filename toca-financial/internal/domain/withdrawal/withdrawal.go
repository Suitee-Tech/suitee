// Package withdrawal models the real-estate agency withdrawing its Abacate Pay
// balance ("saque da imobiliária"). Each withdrawal maps to one Abacate Pay
// payout — the v2 payout API has no recipient field, so a payout always
// settles to the merchant account's own configured destination.
package withdrawal

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

// MinAmountCents is Abacate Pay's minimum payout amount (R$ 3.50).
const MinAmountCents = 350

type Status string

const (
	StatusPending   Status = "PENDING"   // requested, awaiting approval
	StatusApproved  Status = "APPROVED"  // approved, awaiting submission to Abacate Pay
	StatusSubmitted Status = "SUBMITTED" // sent to Abacate Pay, awaiting the payout webhook
	StatusComplete  Status = "COMPLETE"  // Abacate Pay confirmed the payout
	StatusFailed    Status = "FAILED"    // Abacate Pay rejected/failed the payout
	StatusCancelled Status = "CANCELLED" // cancelled before submission
)

// HistoryEntry records one state transition, for the audit trail.
type HistoryEntry struct {
	At     time.Time `json:"at"`
	Action string    `json:"action"`
	Actor  string    `json:"actor,omitempty"`
	Note   string    `json:"note,omitempty"`
}

// Withdrawal is a request to withdraw the agency's Abacate Pay balance.
type Withdrawal struct {
	ID               string         `json:"id"`
	TenantID         string         `json:"tenant_id"`
	AmountCents      int64          `json:"amount_cents"`
	Description      string         `json:"description,omitempty"`
	ExternalID       string         `json:"external_id"`
	AbacatePayoutID  string         `json:"abacate_payout_id,omitempty"`
	Status           Status         `json:"status"`
	PlatformFeeCents int64          `json:"platform_fee_cents,omitempty"`
	ReceiptURL       string         `json:"receipt_url,omitempty"`
	RequestedBy      string         `json:"requested_by,omitempty"`
	ApprovedBy       string         `json:"approved_by,omitempty"`
	ApprovedAt       *time.Time     `json:"approved_at,omitempty"`
	SubmittedAt      *time.Time     `json:"submitted_at,omitempty"`
	SettledAt        *time.Time     `json:"settled_at,omitempty"`
	SubmitAttempts   int            `json:"submit_attempts,omitempty"`
	LastError        string         `json:"last_error,omitempty"`
	History          []HistoryEntry `json:"history,omitempty"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
}

// Sentinel errors so the service can branch on cause without string-matching.
var (
	ErrAmountTooLow  = errors.New("withdrawal amount must be at least R$ 3.50")
	ErrNotPending    = errors.New("withdrawal is not pending approval")
	ErrNotApproved   = errors.New("withdrawal is not approved for submission")
	ErrNotCancelable = errors.New("withdrawal can no longer be cancelled")
)

// New builds a PENDING withdrawal. Amount is in cents and must meet the Abacate
// Pay minimum.
func New(tenantID string, amountCents int64, description, requestedBy string) (*Withdrawal, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	if amountCents < MinAmountCents {
		return nil, ErrAmountTooLow
	}
	now := time.Now()
	w := &Withdrawal{
		ID:          uuid.New().String(),
		TenantID:    tenantID,
		AmountCents: amountCents,
		Description: description,
		ExternalID:  "toca-withdrawal-" + uuid.New().String(),
		Status:      StatusPending,
		RequestedBy: requestedBy,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	w.addHistory("requested", requestedBy, "")
	return w, nil
}

func (w *Withdrawal) addHistory(action, actor, note string) {
	now := time.Now()
	w.History = append(w.History, HistoryEntry{At: now, Action: action, Actor: actor, Note: note})
	w.UpdatedAt = now
}

// Settled reports whether the withdrawal reached a terminal state.
func (w *Withdrawal) Settled() bool {
	return w.Status == StatusComplete || w.Status == StatusFailed || w.Status == StatusCancelled
}

// Approve moves a PENDING withdrawal to APPROVED.
func (w *Withdrawal) Approve(actor string) error {
	if w.Status != StatusPending {
		return ErrNotPending
	}
	now := time.Now()
	w.Status = StatusApproved
	w.ApprovedBy = actor
	w.ApprovedAt = &now
	w.addHistory("approved", actor, "")
	return nil
}

// MarkSubmitted records that Abacate Pay accepted the payout.
func (w *Withdrawal) MarkSubmitted(abacatePayoutID string) error {
	if w.Status != StatusApproved {
		return ErrNotApproved
	}
	now := time.Now()
	w.Status = StatusSubmitted
	w.AbacatePayoutID = abacatePayoutID
	w.SubmittedAt = &now
	w.SubmitAttempts++
	w.LastError = ""
	w.addHistory("submitted", "system", "")
	return nil
}

// RecordSubmitFailure notes a failed submission attempt; the withdrawal stays
// APPROVED so it can be retried.
func (w *Withdrawal) RecordSubmitFailure(reason string) {
	w.SubmitAttempts++
	w.LastError = reason
	w.addHistory("submit_failed", "system", reason)
}

// MarkComplete settles the withdrawal from a payout.done webhook. It never
// downgrades an already-terminal withdrawal.
func (w *Withdrawal) MarkComplete(receiptURL string, platformFeeCents int64) {
	if w.Settled() {
		return
	}
	now := time.Now()
	w.Status = StatusComplete
	if receiptURL != "" {
		w.ReceiptURL = receiptURL
	}
	if platformFeeCents > 0 {
		w.PlatformFeeCents = platformFeeCents
	}
	w.SettledAt = &now
	w.addHistory("completed", "system", "")
}

// MarkFailed settles the withdrawal from a payout.failed webhook. It never
// overrides a completed withdrawal.
func (w *Withdrawal) MarkFailed(reason string) {
	if w.Status == StatusComplete || w.Status == StatusCancelled {
		return
	}
	now := time.Now()
	w.Status = StatusFailed
	w.LastError = reason
	w.SettledAt = &now
	w.addHistory("failed", "system", reason)
}

// Cancel aborts a withdrawal that has not yet been submitted.
func (w *Withdrawal) Cancel(actor string) error {
	if w.Status != StatusPending && w.Status != StatusApproved {
		return ErrNotCancelable
	}
	w.Status = StatusCancelled
	w.addHistory("cancelled", actor, "")
	return nil
}
