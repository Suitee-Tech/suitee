package rental_charge_config

import (
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
)

type FirstChargeType string

const (
	SameMonthProRata     FirstChargeType = "same_month_pro_rata"
	NextMonthAccumulated FirstChargeType = "next_month_accumulated"
)

// BundledItem is a fixed extra cost folded into the monthly rent charge
// (condomínio, IPTU, taxa de administração or any tenant-defined custom
// item). The total billed each month is MonthlyAmount + Σ enabled bundled
// items; each appears as a charge.LineItem so the customer sees the
// breakdown on a single consolidated amount. For variable utility costs
// (água, luz por consumo) use UtilityAccount in VARIABLE_SEPARATE mode
// instead — those flow as separate charges.
type BundledItem struct {
	// Key identifies the bundle slot (well-known: condominio, iptu,
	// admin_fee, seguro_fianca; or "custom" for user-defined items).
	Key         string `json:"key"`
	Description string `json:"description"`
	AmountCents int64  `json:"amount_cents"`
	Enabled     bool   `json:"enabled"`
}

// RentAdjustment is an immutable, ordered rental-price revision. Persisting
// the schedule prevents an older broker delivery from reverting a newer
// amount and lets future charges use the value effective for their date.
type RentAdjustment struct {
	EventID       string    `json:"event_id"`
	EffectiveFrom time.Time `json:"effective_from"`
	MonthlyAmount int64     `json:"monthly_amount"`
	OccurredAt    time.Time `json:"occurred_at"`
}

type RentalChargeConfig struct {
	ID              string          `json:"id"`
	TenantID        string          `json:"tenant_id"`
	PropertyID      string          `json:"property_id"`
	ContractID      string          `json:"contract_id"`
	TenantPartyID   string          `json:"tenant_party_id"`
	OwnerID         string          `json:"owner_id"`
	StartDate       time.Time       `json:"start_date"`
	EndDate         time.Time       `json:"end_date"`
	FirstChargeDate time.Time       `json:"first_charge_date"`
	FirstChargeType FirstChargeType `json:"first_charge_type"`
	DefaultDueDay   int             `json:"default_due_day"`
	MonthlyAmount   int64           `json:"monthly_amount"`
	// BaseMonthlyAmount is the value before the first scheduled readjustment.
	// Legacy rows leave it zero and fall back to MonthlyAmount.
	BaseMonthlyAmount int64            `json:"base_monthly_amount,omitempty"`
	Adjustments       []RentAdjustment `json:"adjustments,omitempty"`
	FirstChargePaid   bool             `json:"first_charge_paid"`
	// MonthlyProductRevision bumps when the rent is readjusted or bundled
	// items change. It's a plain counter that flows into the source_event_id
	// of regenerated charges so they don't collide on the unique index.
	MonthlyProductRevision int `json:"monthly_product_revision"`
	// BundledItems are fixed extras inlined into the monthly charge. Empty
	// preserves the legacy behavior of a single "Aluguel + Encargos" line.
	// When non-empty, the buildCharges path:
	//   1. computes the monthly total as MonthlyAmount + Σ enabled items,
	//   2. emits each charge with LineItems = [base, ...enabled items].
	BundledItems []BundledItem `json:"bundled_items,omitempty"`
	CreatedAt    time.Time     `json:"created_at"`
	UpdatedAt    time.Time     `json:"updated_at"`
}

// UnmarshalJSON keeps rows written before RentalChargeConfig gained explicit
// snake_case tags readable during rolling deployments. New keys always win
// when a payload happens to contain both representations; the legacy value is
// only used when its snake_case counterpart is absent.
func (c *RentalChargeConfig) UnmarshalJSON(data []byte) error {
	type rentalChargeConfigWire RentalChargeConfig

	var decoded rentalChargeConfigWire
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}

	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	legacyFields := []struct {
		snakeKey  string
		legacyKey string
		target    any
	}{
		{snakeKey: "id", legacyKey: "ID", target: &decoded.ID},
		{snakeKey: "tenant_id", legacyKey: "TenantID", target: &decoded.TenantID},
		{snakeKey: "property_id", legacyKey: "PropertyID", target: &decoded.PropertyID},
		{snakeKey: "contract_id", legacyKey: "ContractID", target: &decoded.ContractID},
		{snakeKey: "tenant_party_id", legacyKey: "TenantPartyID", target: &decoded.TenantPartyID},
		{snakeKey: "owner_id", legacyKey: "OwnerID", target: &decoded.OwnerID},
		{snakeKey: "start_date", legacyKey: "StartDate", target: &decoded.StartDate},
		{snakeKey: "end_date", legacyKey: "EndDate", target: &decoded.EndDate},
		{snakeKey: "first_charge_date", legacyKey: "FirstChargeDate", target: &decoded.FirstChargeDate},
		{snakeKey: "first_charge_type", legacyKey: "FirstChargeType", target: &decoded.FirstChargeType},
		{snakeKey: "default_due_day", legacyKey: "DefaultDueDay", target: &decoded.DefaultDueDay},
		{snakeKey: "monthly_amount", legacyKey: "MonthlyAmount", target: &decoded.MonthlyAmount},
		{snakeKey: "base_monthly_amount", legacyKey: "BaseMonthlyAmount", target: &decoded.BaseMonthlyAmount},
		{snakeKey: "adjustments", legacyKey: "Adjustments", target: &decoded.Adjustments},
		{snakeKey: "first_charge_paid", legacyKey: "FirstChargePaid", target: &decoded.FirstChargePaid},
		{snakeKey: "monthly_product_revision", legacyKey: "MonthlyProductRevision", target: &decoded.MonthlyProductRevision},
		{snakeKey: "bundled_items", legacyKey: "BundledItems", target: &decoded.BundledItems},
		{snakeKey: "created_at", legacyKey: "CreatedAt", target: &decoded.CreatedAt},
		{snakeKey: "updated_at", legacyKey: "UpdatedAt", target: &decoded.UpdatedAt},
	}
	for _, field := range legacyFields {
		if _, hasCurrent := raw[field.snakeKey]; hasCurrent {
			continue
		}
		legacyValue, hasLegacy := raw[field.legacyKey]
		if !hasLegacy {
			continue
		}
		if err := json.Unmarshal(legacyValue, field.target); err != nil {
			return fmt.Errorf("decode legacy rental charge config field %s: %w", field.legacyKey, err)
		}
	}

	*c = RentalChargeConfig(decoded)
	return nil
}

// TotalMonthlyCents returns the actual cents to bill each month:
// MonthlyAmount + sum of enabled bundled items. Always falls back to
// MonthlyAmount when BundledItems is empty so callers don't branch.
func (c *RentalChargeConfig) TotalMonthlyCents() int64 {
	total := c.MonthlyAmount
	for _, it := range c.BundledItems {
		if it.Enabled {
			total += it.AmountCents
		}
	}
	return total
}

// MonthlyAmountFor resolves the last adjustment effective on asOf. The
// result is deterministic even if persisted events arrived out of order.
func (c *RentalChargeConfig) MonthlyAmountFor(asOf time.Time) int64 {
	amount := c.BaseMonthlyAmount
	if amount <= 0 {
		amount = c.MonthlyAmount
	}
	var selected *RentAdjustment
	for i := range c.Adjustments {
		adj := &c.Adjustments[i]
		if asOf.Before(adj.EffectiveFrom) {
			continue
		}
		if selected == nil || adj.EffectiveFrom.After(selected.EffectiveFrom) ||
			(adj.EffectiveFrom.Equal(selected.EffectiveFrom) && adj.OccurredAt.After(selected.OccurredAt)) {
			selected = adj
		}
	}
	if selected != nil {
		amount = selected.MonthlyAmount
	}
	return amount
}

func (c *RentalChargeConfig) TotalMonthlyCentsFor(asOf time.Time) int64 {
	total := c.MonthlyAmountFor(asOf)
	for _, it := range c.BundledItems {
		if it.Enabled {
			total += it.AmountCents
		}
	}
	return total
}

// ScheduleAdjustment stores a readjustment exactly once. A newer correction
// for the same effective date replaces the older event; a late delivery with
// an older occurred_at is ignored. MonthlyAmount remains the latest scheduled
// value for backward-compatible readers, while MonthlyAmountFor is the source
// of truth for charge generation.
func (c *RentalChargeConfig) ScheduleAdjustment(eventID string, effectiveFrom time.Time, monthlyAmount int64, occurredAt time.Time) (bool, error) {
	eventID = strings.TrimSpace(eventID)
	if eventID == "" {
		return false, errors.New("readjustment event_id is required")
	}
	if effectiveFrom.IsZero() {
		return false, errors.New("readjustment effective_from is required")
	}
	if monthlyAmount <= 0 {
		return false, errors.New("readjustment monthly_amount must be greater than zero")
	}
	if occurredAt.IsZero() {
		return false, errors.New("readjustment occurred_at is required")
	}
	for _, adj := range c.Adjustments {
		if adj.EventID != eventID {
			continue
		}
		if adj.MonthlyAmount != monthlyAmount || !adj.EffectiveFrom.Equal(effectiveFrom) {
			return false, fmt.Errorf("readjustment event_id %s was already used with different data", eventID)
		}
		return false, nil
	}

	if c.BaseMonthlyAmount <= 0 {
		c.BaseMonthlyAmount = c.MonthlyAmount
	}
	incoming := RentAdjustment{EventID: eventID, EffectiveFrom: effectiveFrom, MonthlyAmount: monthlyAmount, OccurredAt: occurredAt}
	replaced := false
	for i, adj := range c.Adjustments {
		if !sameCalendarDay(adj.EffectiveFrom, effectiveFrom) {
			continue
		}
		if !occurredAt.After(adj.OccurredAt) {
			return false, nil
		}
		c.Adjustments[i] = incoming
		replaced = true
		break
	}
	if !replaced {
		c.Adjustments = append(c.Adjustments, incoming)
	}
	sort.SliceStable(c.Adjustments, func(i, j int) bool {
		if c.Adjustments[i].EffectiveFrom.Equal(c.Adjustments[j].EffectiveFrom) {
			return c.Adjustments[i].OccurredAt.Before(c.Adjustments[j].OccurredAt)
		}
		return c.Adjustments[i].EffectiveFrom.Before(c.Adjustments[j].EffectiveFrom)
	})
	c.MonthlyAmount = c.Adjustments[len(c.Adjustments)-1].MonthlyAmount
	c.MonthlyProductRevision++
	c.UpdatedAt = time.Now()
	return true, nil
}

func sameCalendarDay(a, b time.Time) bool {
	ay, am, ad := a.Date()
	by, bm, bd := b.Date()
	return ay == by && am == bm && ad == bd
}

// EnabledBundledItems returns only the items currently active. The order
// is preserved so the UI can render them deterministically.
func (c *RentalChargeConfig) EnabledBundledItems() []BundledItem {
	out := make([]BundledItem, 0, len(c.BundledItems))
	for _, it := range c.BundledItems {
		if it.Enabled {
			out = append(out, it)
		}
	}
	return out
}

func New(tenantID, propertyID, contractID, tenantPartyID, ownerID string, startDate, endDate, firstChargeDate time.Time, firstChargeType FirstChargeType, defaultDueDay int, monthlyAmount int64) (*RentalChargeConfig, error) {
	if tenantID == "" || contractID == "" {
		return nil, errors.New("tenant_id and contract_id are required")
	}
	if propertyID == "" || tenantPartyID == "" || ownerID == "" {
		return nil, errors.New("property_id, tenant_party_id and owner_id are required")
	}
	if defaultDueDay < 1 || defaultDueDay > 31 {
		return nil, errors.New("default_due_day must be between 1 and 31")
	}
	if monthlyAmount <= 0 {
		return nil, errors.New("monthly_amount must be greater than zero")
	}
	if endDate.Before(startDate) {
		return nil, errors.New("end_date must be >= start_date")
	}
	if startDate.AddDate(0, 1, 0).After(endDate) {
		return nil, errors.New("contract term must be at least 1 month")
	}
	now := time.Now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	if endDate.Before(today) {
		return nil, errors.New("end_date must be in the future")
	}
	if err := ValidateFirstChargeType(firstChargeType); err != nil {
		return nil, err
	}

	return &RentalChargeConfig{
		ID:              uuid.New().String(),
		TenantID:        tenantID,
		PropertyID:      propertyID,
		ContractID:      contractID,
		TenantPartyID:   tenantPartyID,
		OwnerID:         ownerID,
		StartDate:       startDate,
		EndDate:         endDate,
		FirstChargeDate: firstChargeDate,
		FirstChargeType: firstChargeType,
		DefaultDueDay:   defaultDueDay,
		MonthlyAmount:   monthlyAmount,
		FirstChargePaid: false,
		CreatedAt:       now,
		UpdatedAt:       now,
	}, nil
}

func ValidateFirstChargeType(t FirstChargeType) error {
	if t == SameMonthProRata || t == NextMonthAccumulated {
		return nil
	}
	return errors.New("invalid first_charge_type")
}

func (c *RentalChargeConfig) CanBeEdited() bool {
	return !c.FirstChargePaid
}

func (c *RentalChargeConfig) GetTermInMonths() int {
	if c.EndDate.Before(c.StartDate) {
		return 0
	}
	sy, sm, sd := c.StartDate.Date()
	ey, em, ed := c.EndDate.Date()
	months := (ey-sy)*12 + int(em-sm)
	if ed < sd {
		months--
	}
	if months < 0 {
		return 0
	}
	return months
}

func CalculateFirstChargeAmount(startDate time.Time, monthlyAmount int64, chargeType FirstChargeType) (int64, error) {
	if monthlyAmount <= 0 {
		return 0, errors.New("monthly_amount must be greater than zero")
	}
	if err := ValidateFirstChargeType(chargeType); err != nil {
		return 0, err
	}

	if chargeType == SameMonthProRata {
		return CalculateProRataAmount(startDate, monthlyAmount), nil
	}

	proRata := CalculateProRataAmount(startDate, monthlyAmount)
	return proRata + monthlyAmount, nil
}

func CalculateProRataAmount(startDate time.Time, monthlyAmount int64) int64 {
	lastDay := endOfMonth(startDate)
	daysInProRata := lastDay.Day() - startDate.Day() + 1
	if daysInProRata < 0 {
		return 0
	}
	return (monthlyAmount * int64(daysInProRata)) / 30
}

func endOfMonth(d time.Time) time.Time {
	return time.Date(d.Year(), d.Month()+1, 0, 0, 0, 0, 0, d.Location())
}
