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
	CreatedAt       time.Time
	UpdatedAt       time.Time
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
	if err := ValidateFirstChargeType(firstChargeType); err != nil {
		return nil, err
	}

	now := time.Now()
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

