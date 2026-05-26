// Package payout_order models the split / commission payment that the
// agency owes to a third party (broker, partner agency, royalty payee)
// after one of its charges is paid. Abacate Pay v2 has no native split:
// CreatePayout settles into the merchant's own bank account. So the
// "repasse" to third parties is modeled here as a state machine that the
// operator drives manually — PENDING_REVIEW → APPROVED → PAID — and the
// actual settlement happens off-platform (PIX, TED) with a proof captured
// in proof_url.
//
// Sibling of withdrawal/withdrawal.go but with a richer recipient model
// and a `group_id` slot so operators can consolidate several orders into
// a single physical transfer ("pagar João R$ 12.500 referente a 7
// cobranças").
package payout_order

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusDraft         Status = "DRAFT"          // created but not yet visible to ops
	StatusPendingReview Status = "PENDING_REVIEW" // awaiting operator triage
	StatusApproved      Status = "APPROVED"       // operator signed off, awaiting settlement
	StatusPaid          Status = "PAID"           // settled off-platform with proof captured
	StatusFailed        Status = "FAILED"         // settlement attempt rejected (rare)
	StatusCancelled     Status = "CANCELLED"      // cancelled before settlement
)

// SourceType records what triggered this order.
type SourceType string

const (
	SourceCharge            SourceType = "charge"             // a charge.paid event
	SourceManual            SourceType = "manual"             // operator-created (no upstream)
	SourceRoyaltySettlement SourceType = "royalty_settlement" // partner_royalties batch
)

// RecipientType identifies who is being paid.
type RecipientType string

const (
	RecipientBroker        RecipientType = "broker"         // commissioned agent (account_id)
	RecipientPartnerTenant RecipientType = "partner_tenant" // peer agency in a cross-deal
	RecipientRoyaltyPayee  RecipientType = "royalty_payee"  // franchisor on a royalty
	RecipientExternal      RecipientType = "external"       // ad-hoc external party
)

// SettlementMethod records how the operator actually moved the money.
// ABACATE_PAYOUT is only valid when the recipient is the agency itself (a
// Withdrawal would be a better fit, but we keep the option for symmetry).
type SettlementMethod string

const (
	SettlementManualPIX    SettlementMethod = "MANUAL_PIX"
	SettlementManualTED    SettlementMethod = "MANUAL_TED"
	SettlementAbacatePayout SettlementMethod = "ABACATE_PAYOUT"
	SettlementOther        SettlementMethod = "OTHER"
)

// HistoryEntry — same shape as Withdrawal.HistoryEntry for cross-tool
// audit consistency.
type HistoryEntry struct {
	At     time.Time `json:"at"`
	Action string    `json:"action"`
	Actor  string    `json:"actor,omitempty"`
	Note   string    `json:"note,omitempty"`
}

// PayoutOrder is the persisted aggregate. Money in cents to avoid float
// drift; SourceRef holds a snapshot of the origin (charge metadata,
// royalty ledger row) so the UI can render context even if the source row
// is later edited.
type PayoutOrder struct {
	ID               string         `json:"id"`
	TenantID         string         `json:"tenant_id"`
	SourceType       SourceType     `json:"source_type"`
	SourceID         string         `json:"source_id,omitempty"`
	SourceRef        map[string]any `json:"source_ref,omitempty"`
	ContractID       string         `json:"contract_id,omitempty"`
	RecipientType    RecipientType  `json:"recipient_type"`
	RecipientID      string         `json:"recipient_id,omitempty"`
	RecipientLabel   string         `json:"recipient_label,omitempty"`
	RecipientPixKey  string         `json:"recipient_pix_key,omitempty"`
	AmountCents      int64          `json:"amount_cents"`
	Currency         string         `json:"currency"`
	Status           Status         `json:"status"`
	SettlementMethod SettlementMethod `json:"settlement_method,omitempty"`
	AbacatePayoutID  string         `json:"abacate_payout_id,omitempty"`
	ExternalID       string         `json:"external_id,omitempty"`
	ProofURL         string         `json:"proof_url,omitempty"`
	ProofFilename    string         `json:"proof_filename,omitempty"`
	GroupID          string         `json:"group_id,omitempty"`
	RequestedBy      string         `json:"requested_by,omitempty"`
	ApprovedBy       string         `json:"approved_by,omitempty"`
	ApprovedAt       *time.Time     `json:"approved_at,omitempty"`
	SettledAt        *time.Time     `json:"settled_at,omitempty"`
	History          []HistoryEntry `json:"history,omitempty"`
	Metadata         map[string]any `json:"metadata,omitempty"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
}

// Sentinel errors — service layer branches on these instead of string
// matching.
var (
	ErrAmountTooLow         = errors.New("payout amount must be > 0")
	ErrInvalidStatus        = errors.New("payout is not in a status that allows this transition")
	ErrInvalidRecipient     = errors.New("invalid recipient_type")
	ErrInvalidSource        = errors.New("invalid source_type")
	ErrInvalidSettlement    = errors.New("invalid settlement_method")
	ErrProofRequired        = errors.New("proof is required when marking the order paid")
)

// New builds a payout order in PENDING_REVIEW state — the default starting
// status for orchestration-emitted orders. Operators can also create
// DRAFT-then-promote orders for manual cases, but the orchestration path
// skips DRAFT.
func New(tenantID string, sourceType SourceType, sourceID string, recipientType RecipientType, recipientID, recipientLabel string, amountCents int64, requestedBy string) (*PayoutOrder, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	if amountCents <= 0 {
		return nil, ErrAmountTooLow
	}
	if err := ValidateSourceType(sourceType); err != nil {
		return nil, err
	}
	if err := ValidateRecipientType(recipientType); err != nil {
		return nil, err
	}
	now := time.Now()
	p := &PayoutOrder{
		ID:             uuid.New().String(),
		TenantID:       tenantID,
		SourceType:     sourceType,
		SourceID:       sourceID,
		RecipientType:  recipientType,
		RecipientID:    recipientID,
		RecipientLabel: recipientLabel,
		AmountCents:    amountCents,
		Currency:       "BRL",
		Status:         StatusPendingReview,
		ExternalID:     "toca-payout-" + uuid.New().String(),
		RequestedBy:    requestedBy,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	p.addHistory("created", requestedBy, "")
	return p, nil
}

func ValidateSourceType(t SourceType) error {
	switch t {
	case SourceCharge, SourceManual, SourceRoyaltySettlement:
		return nil
	}
	return ErrInvalidSource
}

func ValidateRecipientType(t RecipientType) error {
	switch t {
	case RecipientBroker, RecipientPartnerTenant, RecipientRoyaltyPayee, RecipientExternal:
		return nil
	}
	return ErrInvalidRecipient
}

func ValidateSettlementMethod(m SettlementMethod) error {
	switch m {
	case SettlementManualPIX, SettlementManualTED, SettlementAbacatePayout, SettlementOther, "":
		return nil
	}
	return ErrInvalidSettlement
}

func (p *PayoutOrder) addHistory(action, actor, note string) {
	now := time.Now()
	p.History = append(p.History, HistoryEntry{At: now, Action: action, Actor: actor, Note: note})
	p.UpdatedAt = now
}

// Approve moves PENDING_REVIEW → APPROVED. Approval signals the operator
// is ready to settle but does NOT call any external API — the actual
// settlement happens off-platform.
func (p *PayoutOrder) Approve(actor string) error {
	if p.Status != StatusPendingReview && p.Status != StatusDraft {
		return ErrInvalidStatus
	}
	now := time.Now()
	p.Status = StatusApproved
	p.ApprovedBy = actor
	p.ApprovedAt = &now
	p.addHistory("approved", actor, "")
	return nil
}

// MarkPaid records that the operator settled the payout off-platform. A
// proofURL is required because that's our audit trail — the actual money
// movement happened outside our system.
func (p *PayoutOrder) MarkPaid(actor, method, proofURL, proofFilename, note string) error {
	if p.Status != StatusApproved {
		return ErrInvalidStatus
	}
	if err := ValidateSettlementMethod(SettlementMethod(method)); err != nil {
		return err
	}
	if proofURL == "" {
		return ErrProofRequired
	}
	now := time.Now()
	p.Status = StatusPaid
	p.SettlementMethod = SettlementMethod(method)
	p.ProofURL = proofURL
	p.ProofFilename = proofFilename
	p.SettledAt = &now
	p.addHistory("paid", actor, note)
	return nil
}

// MarkFailed records that a settlement attempt failed (rare — usually a
// retry happens off-platform too). Allowed from APPROVED only.
func (p *PayoutOrder) MarkFailed(actor, reason string) error {
	if p.Status != StatusApproved {
		return ErrInvalidStatus
	}
	p.Status = StatusFailed
	p.addHistory("failed", actor, reason)
	return nil
}

// Cancel aborts the payout while still cancellable (DRAFT, PENDING_REVIEW
// or APPROVED). PAID and FAILED are terminal.
func (p *PayoutOrder) Cancel(actor, reason string) error {
	if p.Status == StatusPaid || p.Status == StatusFailed || p.Status == StatusCancelled {
		return ErrInvalidStatus
	}
	p.Status = StatusCancelled
	p.addHistory("cancelled", actor, reason)
	return nil
}

// AssignGroup attaches a consolidation group_id. Operators use this to
// collapse several individual payouts to the same recipient into a single
// physical transfer. The constituent orders still exist as separate
// records; only the group_id ties them together for accounting.
func (p *PayoutOrder) AssignGroup(groupID, actor string) error {
	if p.Status != StatusPendingReview && p.Status != StatusApproved {
		return ErrInvalidStatus
	}
	p.GroupID = groupID
	p.addHistory("grouped", actor, groupID)
	return nil
}

// Terminal reports whether the order has reached an end state.
func (p *PayoutOrder) Terminal() bool {
	return p.Status == StatusPaid || p.Status == StatusFailed || p.Status == StatusCancelled
}
