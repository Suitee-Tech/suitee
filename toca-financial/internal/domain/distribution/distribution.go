// Package distribution models scheduled distributions of money the agency owes
// to third parties — co-brokerage commission splits and franchise royalties.
// Abacate Pay v2 cannot pay arbitrary recipients, so each item is an obligation
// settled manually by an operator ("baixa manual").
package distribution

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

type Kind string

const (
	KindCoBrokerage      Kind = "CO_BROKERAGE"
	KindFranchiseRoyalty Kind = "FRANCHISE_ROYALTY"
)

type Status string

const (
	StatusOpen    Status = "OPEN"    // has unpaid items
	StatusSettled Status = "SETTLED" // every item paid
	StatusVoided  Status = "VOIDED"
)

type ItemStatus string

const (
	ItemPending ItemStatus = "PENDING"
	ItemPaid    ItemStatus = "PAID"
)

type PayeeType string

const (
	PayeeBroker     PayeeType = "BROKER"
	PayeeFranchisor PayeeType = "FRANCHISOR"
)

// Item is one payee leg of a distribution — an obligation settled manually.
type Item struct {
	ID          string     `json:"id"`
	PayeeType   PayeeType  `json:"payee_type"`
	PayeeID     string     `json:"payee_id,omitempty"`
	PayeeName   string     `json:"payee_name,omitempty"`
	Role        string     `json:"role,omitempty"` // captador/visitador/fechamento (co-brokerage)
	AmountCents int64      `json:"amount_cents"`
	Status      ItemStatus `json:"status"`
	PaidAt      *time.Time `json:"paid_at,omitempty"`
	PaidBy      string     `json:"paid_by,omitempty"`
	Note        string     `json:"note,omitempty"`
}

// Distribution is a computed set of payment obligations.
type Distribution struct {
	ID             string    `json:"id"`
	TenantID       string    `json:"tenant_id"`
	Kind           Kind      `json:"kind"`
	SourceType     string    `json:"source_type,omitempty"` // "deal" | "royalty_agreement"
	SourceID       string    `json:"source_id,omitempty"`
	ReferenceMonth string    `json:"reference_month,omitempty"` // YYYY-MM
	Description    string    `json:"description,omitempty"`
	TotalCents     int64     `json:"total_cents"`
	Status         Status    `json:"status"`
	Items          []Item    `json:"items"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

var (
	ErrNoItems      = errors.New("distribution must have at least one item")
	ErrItemNotFound = errors.New("distribution item not found")
	ErrItemPaid     = errors.New("distribution item is already paid")
	ErrVoided       = errors.New("distribution is voided")
)

// New builds an OPEN distribution. Items missing an id/status are initialised.
func New(tenantID string, kind Kind, sourceType, sourceID, referenceMonth, description string, items []Item) (*Distribution, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	if len(items) == 0 {
		return nil, ErrNoItems
	}
	for i := range items {
		if items[i].ID == "" {
			items[i].ID = uuid.New().String()
		}
		if items[i].Status == "" {
			items[i].Status = ItemPending
		}
	}
	now := time.Now()
	d := &Distribution{
		ID:             uuid.New().String(),
		TenantID:       tenantID,
		Kind:           kind,
		SourceType:     sourceType,
		SourceID:       sourceID,
		ReferenceMonth: referenceMonth,
		Description:    description,
		Items:          items,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	d.recalc()
	return d, nil
}

// recalc refreshes TotalCents and Status from the items.
func (d *Distribution) recalc() {
	var total int64
	allPaid := true
	for _, it := range d.Items {
		total += it.AmountCents
		if it.Status != ItemPaid {
			allPaid = false
		}
	}
	d.TotalCents = total
	if d.Status == StatusVoided {
		return
	}
	if allPaid {
		d.Status = StatusSettled
	} else {
		d.Status = StatusOpen
	}
}

// MarkItemPaid settles one obligation manually.
func (d *Distribution) MarkItemPaid(itemID, actor, note string) error {
	if d.Status == StatusVoided {
		return ErrVoided
	}
	for i := range d.Items {
		if d.Items[i].ID != itemID {
			continue
		}
		if d.Items[i].Status == ItemPaid {
			return ErrItemPaid
		}
		now := time.Now()
		d.Items[i].Status = ItemPaid
		d.Items[i].PaidAt = &now
		d.Items[i].PaidBy = actor
		if note != "" {
			d.Items[i].Note = note
		}
		d.UpdatedAt = now
		d.recalc()
		return nil
	}
	return ErrItemNotFound
}
