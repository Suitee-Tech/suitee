package charge

import (
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/domain/valueobjects"
)

type Status string

const (
	StatusPending       Status = "PENDING"
	StatusPaid          Status = "PAID"
	StatusOverdue       Status = "OVERDUE"
	StatusCancelled     Status = "CANCELLED"
	StatusPartiallyPaid Status = "PARTIALLY_PAID"
	StatusReversed      Status = "REVERSED"
)

type ChargeType string

const (
	TypeRent        ChargeType = "RENT"
	TypeSale        ChargeType = "SALE"
	TypeCondominio  ChargeType = "CONDOMINIO"
	TypeIPTU        ChargeType = "IPTU"
	TypeUtility     ChargeType = "UTILITY"
	TypeMaintenance ChargeType = "MAINTENANCE"
	TypeOther       ChargeType = "OTHER"
)

type Charge struct {
	ID         string `json:"id"`
	TenantID   string `json:"tenant_id"`
	ContractID string `json:"contract_id"`
	// DealID is the upstream deal that originated this charge (when applicable).
	// Persisted as `metadata->>'deal_id'` since the table uses JSONB storage;
	// indexed via supabase migration 20260510120000_charge_rental_indexes.sql.
	// Lets queries like "all charges of deal X" or "lead financial summary"
	// traverse the chain without joining via contract.
	DealID string `json:"deal_id,omitempty"`
	// LeadID denormalizes the customer lead id for the same reason — we want
	// to answer "everything this lead owes" without going through deal+contract.
	LeadID         string              `json:"lead_id,omitempty"`
	TenantPartyID  string              `json:"tenant_party_id"`
	OwnerID        string              `json:"owner_id"`
	PropertyID     string              `json:"property_id"`
	Type           ChargeType          `json:"type"`
	Description    string              `json:"description"`
	ReferenceMonth string              `json:"reference_month"`
	Amount         valueobjects.Money  `json:"amount"`
	LateFee        valueobjects.Money  `json:"late_fee"`
	Interest       valueobjects.Money  `json:"interest"`
	Discount       valueobjects.Money  `json:"discount"`
	TotalAmount    valueobjects.Money  `json:"total_amount"`
	DueDate        time.Time           `json:"due_date"`
	PaidAt         *time.Time          `json:"paid_at,omitempty"`
	PaidAmount     *valueobjects.Money `json:"paid_amount,omitempty"`
	PaymentMethod  string              `json:"payment_method,omitempty"`
	// Payments is the append-only log of every payment received against
	// this charge. The accumulated PaidAmount is Σ Payments.AmountCents.
	Payments []PaymentEntry `json:"payments,omitempty"`
	Status   Status         `json:"status"`
	// RemindersSent is an append-only log of notification dispatches for this
	// charge. Populated by ChargeService.Notify after a successful send. UI
	// uses the count + last timestamp to badge the row and warn operators
	// before triggering duplicates within a short window.
	RemindersSent []ReminderEntry `json:"reminders_sent,omitempty"`
	AppliedEventIDs []string `json:"applied_event_ids,omitempty"`
	// SourceEventID is a deterministic identifier for the upstream event
	// that produced this charge — set by handlers that consume cross-service
	// events (maintenance.requested, inspection.deductions_recorded, etc.).
	// Empty for charges created directly by operators. Backed by a partial
	// unique index in supabase (migration 20260518120000) so retries from
	// the broker don't create duplicates. Derived via
	// events.DeriveNotificationID — see pkg/events/dedup.go.
	SourceEventID string `json:"source_event_id,omitempty"`
	// LineItems discriminates the components that make up Amount when a
	// single charge is a *bundle* of conceptual line items — e.g. rental
	// charges that fold in fixed bundled extras (condomínio, IPTU, taxa de
	// administração). When set, Σ LineItems.AmountCents must equal
	// Amount.Cents(); enforced by ValidateLineItems. The frontend renders
	// the breakdown so the customer sees "Aluguel R$ 2.500 + Condomínio
	// R$ 800" on a single charge. Empty for charges that are not bundles.
	LineItems []LineItem `json:"line_items,omitempty"`
	CreatedAt time.Time  `json:"created_at"`
	UpdatedAt time.Time  `json:"updated_at"`
}

// LineItem represents one component inside a charge bundle. SourceType +
// SourceID let the UI link back to the configuration that originated the
// item (e.g. "rental_bundled_item" with the bundled item key, or
// "utility_account" when an UtilityAccount in BUNDLED mode was inlined).
type LineItem struct {
	Description string `json:"description"`
	AmountCents int64  `json:"amount_cents"`
	SourceType  string `json:"source_type,omitempty"`
	SourceID    string `json:"source_id,omitempty"`
}

// ReminderEntry records one notification dispatch attempt. Channels stores
// the channels that actually delivered (e.g. ["email"], ["email","in_app"]).
// Recipient is the primary destination (email address, account_id, etc.) —
// kept loose so the audit works regardless of which channel won the race.
//
// SentBy is the typed token ("user:<account_id>", "rule:<rule_id>",
// "system"). SentByLabel is a human-readable snapshot captured at dispatch
// time so the audit stays interpretable even if the broker is removed or
// the rule renamed later. Frontend prefers the label and falls back to the
// live lookup when missing (older entries).
type ReminderEntry struct {
	SentAt      time.Time `json:"sent_at"`
	Channels    []string  `json:"channels"`
	Recipient   string    `json:"recipient,omitempty"`
	SentBy      string    `json:"sent_by,omitempty"`
	SentByLabel string    `json:"sent_by_label,omitempty"`
}

// PaymentEntry records a single payment event. Payments are append-only
// so every partial and full payment is preserved independently. The
// accumulated PaidAmount on the charge is the sum of all entries.
type PaymentEntry struct {
	AmountCents int64     `json:"amount_cents"`
	Method      string    `json:"method"`
	PaidAt      time.Time `json:"paid_at"`
}

func New(contractID, tenantPartyID, ownerID, propertyID, tenantID string, chargeType ChargeType, description, referenceMonth string, amount float64, dueDate time.Time) (*Charge, error) {
	if amount <= 0 {
		return nil, errors.New("amount must be greater than zero")
	}
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}

	now := time.Now()
	moneyAmount := valueobjects.NewMoneyFromFloat(amount)

	return &Charge{
		ID:             uuid.New().String(),
		TenantID:       tenantID,
		ContractID:     contractID,
		TenantPartyID:  tenantPartyID,
		OwnerID:        ownerID,
		PropertyID:     propertyID,
		Type:           chargeType,
		Description:    description,
		ReferenceMonth: referenceMonth,
		Amount:         moneyAmount,
		TotalAmount:    moneyAmount,
		DueDate:        dueDate,
		Status:         StatusPending,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

// NewWithLineItems mirrors New but also sets a non-empty LineItems slice.
// The sum of LineItems.AmountCents must equal amount (in cents). The
// charge is otherwise initialized identically to New — type, dueDate and
// status all flow through the same construction.
func NewWithLineItems(contractID, tenantPartyID, ownerID, propertyID, tenantID string, chargeType ChargeType, description, referenceMonth string, amount float64, dueDate time.Time, items []LineItem) (*Charge, error) {
	c, err := New(contractID, tenantPartyID, ownerID, propertyID, tenantID, chargeType, description, referenceMonth, amount, dueDate)
	if err != nil {
		return nil, err
	}
	if err := ValidateLineItems(items, c.Amount.Cents()); err != nil {
		return nil, err
	}
	c.LineItems = items
	return c, nil
}

// ValidateLineItems checks that the breakdown matches the parent amount.
// A 1-cent residual is tolerated to accommodate rounding when bundled
// percentages are involved; anything larger is rejected so we don't
// silently bill the customer a different value than the items display.
func ValidateLineItems(items []LineItem, totalCents int64) error {
	if len(items) == 0 {
		return nil
	}
	var sum int64
	for i, it := range items {
		if it.AmountCents <= 0 {
			return fmt.Errorf("line_items[%d]: amount_cents must be > 0", i)
		}
		if it.Description == "" {
			return fmt.Errorf("line_items[%d]: description is required", i)
		}
		sum += it.AmountCents
	}
	delta := sum - totalCents
	if delta < 0 {
		delta = -delta
	}
	if delta > 1 {
		return fmt.Errorf("line_items sum (%d) does not match charge amount (%d cents)", sum, totalCents)
	}
	return nil
}

func (c *Charge) CalculateTotal() {
	// Total = Amount + LateFee + Interest - Discount
	sub, _ := c.Amount.Add(c.LateFee).Add(c.Interest).Subtract(c.Discount)
	c.TotalAmount = sub
}

func (c *Charge) CalculateLateFees(lateFeePercent, monthlyInterestPercent float64) {
	if c.Status == StatusPaid || c.Status == StatusCancelled {
		return
	}
	if time.Now().Before(c.DueDate) {
		return
	}

	daysOverdue := int(time.Since(c.DueDate).Hours() / 24)
	if daysOverdue <= 0 {
		return
	}

	c.LateFee = c.Amount.Percentage(lateFeePercent)

	dailyInterestRate := (monthlyInterestPercent / 100) / 30
	c.Interest = valueobjects.NewMoneyFromFloat(c.Amount.Float() * dailyInterestRate * float64(daysOverdue))

	c.CalculateTotal()
}

func (c *Charge) Pay(amount float64, method string) error {
	if c.Status == StatusPaid {
		return errors.New("charge is already paid")
	}
	if c.Status == StatusCancelled {
		return errors.New("cannot pay a cancelled charge")
	}

	if amount <= 0 {
		return errors.New("payment amount must be greater than zero")
	}

	now := time.Now()
	moneyAmount := valueobjects.NewMoneyFromFloat(amount)
	c.PaidAt = &now
	c.PaymentMethod = method
	c.UpdatedAt = now

	// Append payment entry (append-only audit log)
	entry := PaymentEntry{
		AmountCents: moneyAmount.Cents(),
		Method:      method,
		PaidAt:      now,
	}
	c.Payments = append(c.Payments, entry)

	// Accumulate PaidAmount instead of replacing
	if c.PaidAmount != nil {
		acc := c.PaidAmount.Add(moneyAmount)
		c.PaidAmount = &acc
	} else {
		c.PaidAmount = &moneyAmount
	}

	if c.PaidAmount.Cents() >= c.TotalAmount.Cents() {
		c.Status = StatusPaid
	} else {
		c.Status = StatusPartiallyPaid
	}

	return nil
}

func (c *Charge) Cancel() error {
	if c.Status == StatusPaid {
		return errors.New("cannot cancel a paid charge")
	}
	c.Status = StatusCancelled
	c.UpdatedAt = time.Now()
	return nil
}

// Reverse transita de PAID para REVERSED, permitindo a reversão contábil
// de uma charge já paga. Idempotente se já estiver REVERSED.
func (c *Charge) Reverse(reason string) error {
	if c.Status == StatusReversed {
		return nil
	}
	if c.Status != StatusPaid {
		return errors.New("only PAID charges can be reversed")
	}
	c.Status = StatusReversed
	c.UpdatedAt = time.Now()
	return nil
}

func (c *Charge) MarkOverdue() error {
	if c.Status == StatusPaid || c.Status == StatusCancelled {
		return errors.New("cannot mark as overdue if paid or cancelled")
	}
	c.Status = StatusOverdue
	c.UpdatedAt = time.Now()
	return nil
}

func (c *Charge) DaysOverdue() int {
	if c.Status == StatusPaid || c.Status == StatusCancelled {
		return 0
	}
	if time.Now().Before(c.DueDate) {
		return 0
	}
	return int(time.Since(c.DueDate).Hours() / 24)
}
