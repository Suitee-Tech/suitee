package rental_charge_config

import (
	"errors"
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
// breakdown, while the gateway only sees the consolidated amount. For
// variable utility costs (água, luz por consumo) use UtilityAccount in
// VARIABLE_SEPARATE mode instead — those flow as separate charges.
type BundledItem struct {
	// Key identifies the bundle slot (well-known: condominio, iptu,
	// admin_fee, seguro_fianca; or "custom" for user-defined items).
	Key         string `json:"key"`
	Description string `json:"description"`
	AmountCents int64  `json:"amount_cents"`
	Enabled     bool   `json:"enabled"`
}

type RentalChargeConfig struct {
	ID              string
	TenantID        string
	PropertyID      string
	ContractID      string
	TenantPartyID   string
	OwnerID         string
	StartDate       time.Time
	EndDate         time.Time
	FirstChargeDate time.Time
	FirstChargeType FirstChargeType
	DefaultDueDay   int
	MonthlyAmount   int64
	FirstChargePaid bool
	// AbacateMonthlyProductID is the shared Abacate Pay product backing every
	// recurring monthly rent charge of this config.
	AbacateMonthlyProductID string
	// AbacateFirstProductID is the Abacate Pay product backing the (pro-rata)
	// first rent charge.
	AbacateFirstProductID string
	// MonthlyProductRevision bumps when the rent is readjusted so a freshly
	// created product gets a unique externalId.
	MonthlyProductRevision int
	// BundledItems are fixed extras inlined into the monthly charge. Empty
	// preserves the legacy behavior of a single "Aluguel + Encargos" line.
	// When non-empty, the buildCharges path:
	//   1. computes the monthly total as MonthlyAmount + Σ enabled items,
	//   2. emits each charge with LineItems = [base, ...enabled items],
	//   3. re-issues the Abacate Pay product on revision bump so the
	//      checkout reflects the new total.
	BundledItems []BundledItem `json:"bundled_items,omitempty"`
	CreatedAt    time.Time
	UpdatedAt    time.Time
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
