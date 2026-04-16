package mongodb

import (
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type RentalChargeConfigModel struct {
	ID              string    `bson:"_id"`
	TenantID        string    `bson:"tenant_id"`
	PropertyID      string    `bson:"property_id"`
	ContractID      string    `bson:"contract_id"`
	TenantPartyID   string    `bson:"tenant_party_id"`
	OwnerID         string    `bson:"owner_id"`
	StartDate       time.Time `bson:"start_date"`
	EndDate         time.Time `bson:"end_date"`
	FirstChargeDate time.Time `bson:"first_charge_date"`
	FirstChargeType string    `bson:"first_charge_type"`
	DefaultDueDay   int       `bson:"default_due_day"`
	MonthlyAmount   int64     `bson:"monthly_amount"`
	FirstChargePaid bool      `bson:"first_charge_paid"`
	CreatedAt       time.Time `bson:"created_at"`
	UpdatedAt       time.Time `bson:"updated_at"`
}

func toRentalChargeConfigModel(c *rental_charge_config.RentalChargeConfig) *RentalChargeConfigModel {
	if c == nil {
		return nil
	}
	return &RentalChargeConfigModel{
		ID:              c.ID,
		TenantID:        c.TenantID,
		PropertyID:      c.PropertyID,
		ContractID:      c.ContractID,
		TenantPartyID:   c.TenantPartyID,
		OwnerID:         c.OwnerID,
		StartDate:       c.StartDate,
		EndDate:         c.EndDate,
		FirstChargeDate: c.FirstChargeDate,
		FirstChargeType: string(c.FirstChargeType),
		DefaultDueDay:   c.DefaultDueDay,
		MonthlyAmount:   c.MonthlyAmount,
		FirstChargePaid: c.FirstChargePaid,
		CreatedAt:       c.CreatedAt,
		UpdatedAt:       c.UpdatedAt,
	}
}

func fromRentalChargeConfigModel(m *RentalChargeConfigModel) *rental_charge_config.RentalChargeConfig {
	if m == nil {
		return nil
	}
	return &rental_charge_config.RentalChargeConfig{
		ID:              m.ID,
		TenantID:        m.TenantID,
		PropertyID:      m.PropertyID,
		ContractID:      m.ContractID,
		TenantPartyID:   m.TenantPartyID,
		OwnerID:         m.OwnerID,
		StartDate:       m.StartDate,
		EndDate:         m.EndDate,
		FirstChargeDate: m.FirstChargeDate,
		FirstChargeType: rental_charge_config.FirstChargeType(m.FirstChargeType),
		DefaultDueDay:   m.DefaultDueDay,
		MonthlyAmount:   m.MonthlyAmount,
		FirstChargePaid: m.FirstChargePaid,
		CreatedAt:       m.CreatedAt,
		UpdatedAt:       m.UpdatedAt,
	}
}

