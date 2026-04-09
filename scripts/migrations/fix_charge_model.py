import os

filepath = 'toca-financial/internal/repository/mongodb/charge_model.go'

with open(filepath, 'w') as f:
    f.write("""package mongodb

import (
"time"
"github.com/oginoino/toca/pkg/domain/valueobjects"
"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type ChargeModel struct {
ID             string            `bson:"_id"`
TenantID       string            `bson:"tenant_id"`
ContractID     string            `bson:"contract_id"`
TenantPartyID  string            `bson:"tenant_party_id"`
OwnerID        string            `bson:"owner_id"`
PropertyID     string            `bson:"property_id"`
Type           charge.ChargeType `bson:"type"`
Description    string            `bson:"description"`
ReferenceMonth string            `bson:"reference_month"`
Amount         int64             `bson:"amount"` // storing cents
LateFee        int64             `bson:"late_fee"`
Interest       int64             `bson:"interest"`
Discount       int64             `bson:"discount"`
TotalAmount    int64             `bson:"total_amount"`
DueDate        time.Time         `bson:"due_date"`
PaymentURL     string            `bson:"payment_url,omitempty"`
PaymentID      string            `bson:"payment_id,omitempty"`
PaidAt         *time.Time        `bson:"paid_at,omitempty"`
PaidAmount     *int64            `bson:"paid_amount,omitempty"`
PaymentMethod  string            `bson:"payment_method,omitempty"`
Status         charge.Status     `bson:"status"`
CreatedAt      time.Time         `bson:"created_at"`
UpdatedAt      time.Time         `bson:"updated_at"`
}

func toChargeModel(c *charge.Charge) *ChargeModel {
m := &ChargeModel{
ID:             c.ID,
TenantID:       c.TenantID,
ContractID:     c.ContractID,
TenantPartyID:  c.TenantPartyID,
OwnerID:        c.OwnerID,
PropertyID:     c.PropertyID,
Type:           c.Type,
Description:    c.Description,
ReferenceMonth: c.ReferenceMonth,
Amount:         c.Amount.Cents(),
LateFee:        c.LateFee.Cents(),
Interest:       c.Interest.Cents(),
Discount:       c.Discount.Cents(),
TotalAmount:    c.TotalAmount.Cents(),
DueDate:        c.DueDate,
PaymentURL:     c.PaymentURL,
PaymentID:      c.PaymentID,
PaidAt:         c.PaidAt,
PaymentMethod:  c.PaymentMethod,
Status:         c.Status,
CreatedAt:      c.CreatedAt,
UpdatedAt:      c.UpdatedAt,
}
if c.PaidAmount != nil {
cents := c.PaidAmount.Cents()
m.PaidAmount = &cents
}
return m
}

func fromChargeModel(m *ChargeModel) *charge.Charge {
c := &charge.Charge{
ID:             m.ID,
TenantID:       m.TenantID,
ContractID:     m.ContractID,
TenantPartyID:  m.TenantPartyID,
OwnerID:        m.OwnerID,
PropertyID:     m.PropertyID,
Type:           m.Type,
Description:    m.Description,
ReferenceMonth: m.ReferenceMonth,
Amount:         valueobjects.NewMoney(m.Amount),
LateFee:        valueobjects.NewMoney(m.LateFee),
Interest:       valueobjects.NewMoney(m.Interest),
Discount:       valueobjects.NewMoney(m.Discount),
TotalAmount:    valueobjects.NewMoney(m.TotalAmount),
DueDate:        m.DueDate,
PaymentURL:     m.PaymentURL,
PaymentID:      m.PaymentID,
PaidAt:         m.PaidAt,
PaymentMethod:  m.PaymentMethod,
Status:         m.Status,
CreatedAt:      m.CreatedAt,
UpdatedAt:      m.UpdatedAt,
}
if m.PaidAmount != nil {
money := valueobjects.NewMoney(*m.PaidAmount)
c.PaidAmount = &money
}
return c
}
""")

print("Charge model persistence fixed.")
