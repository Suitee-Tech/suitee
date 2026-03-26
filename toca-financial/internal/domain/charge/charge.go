package charge

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusPending       Status = "PENDING"
	StatusPaid          Status = "PAID"
	StatusOverdue       Status = "OVERDUE"
	StatusCancelled     Status = "CANCELLED"
	StatusPartiallyPaid Status = "PARTIALLY_PAID"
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
	ID             string     `json:"id" bson:"_id"`
	TenantID       string     `json:"tenant_id" bson:"tenant_id"`
	ContractID     string     `json:"contract_id" bson:"contract_id"`
	TenantPartyID  string     `json:"tenant_party_id" bson:"tenant_party_id"`
	OwnerID        string     `json:"owner_id" bson:"owner_id"`
	PropertyID     string     `json:"property_id" bson:"property_id"`
	Type           ChargeType `json:"type" bson:"type"`
	Description    string     `json:"description" bson:"description"`
	ReferenceMonth string     `json:"reference_month" bson:"reference_month"`
	Amount         float64    `json:"amount" bson:"amount"`
	LateFee        float64    `json:"late_fee" bson:"late_fee"`
	Interest       float64    `json:"interest" bson:"interest"`
	Discount       float64    `json:"discount" bson:"discount"`
	TotalAmount    float64    `json:"total_amount" bson:"total_amount"`
	DueDate        time.Time  `json:"due_date" bson:"due_date"`
	PaymentURL     string     `json:"payment_url,omitempty" bson:"payment_url,omitempty"`
	PaymentID      string     `json:"payment_id,omitempty" bson:"payment_id,omitempty"`
	PaidAt         *time.Time `json:"paid_at,omitempty" bson:"paid_at,omitempty"`
	PaidAmount     *float64   `json:"paid_amount,omitempty" bson:"paid_amount,omitempty"`
	PaymentMethod  string     `json:"payment_method,omitempty" bson:"payment_method,omitempty"`
	Status         Status     `json:"status" bson:"status"`
	CreatedAt      time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at" bson:"updated_at"`
}

func New(contractID, tenantPartyID, ownerID, propertyID, tenantID string, chargeType ChargeType, description, referenceMonth string, amount float64, dueDate time.Time) (*Charge, error) {
	if amount <= 0 {
		return nil, errors.New("amount must be greater than zero")
	}
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}

	now := time.Now()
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
		Amount:         amount,
		TotalAmount:    amount,
		DueDate:        dueDate,
		Status:         StatusPending,
		CreatedAt:      now,
		UpdatedAt:      now,
	}, nil
}

func (c *Charge) CalculateTotal() {
	c.TotalAmount = c.Amount + c.LateFee + c.Interest - c.Discount
}

func (c *Charge) CalculateLateFees(lateFeePercent, monthlyInterestPercent float64) {
	if c.Status == StatusPaid || c.Status == StatusCancelled {
		return
	}
	if time.Now().Before(c.DueDate) {
		return
	}

	daysOverdue := int(time.Now().Sub(c.DueDate).Hours() / 24)
	if daysOverdue <= 0 {
		return
	}

	// Late fee: flat percentage on original amount (typically 2%)
	c.LateFee = c.Amount * (lateFeePercent / 100)

	// Interest: monthly rate pro-rata daily (typically 1% per month)
	dailyInterestRate := (monthlyInterestPercent / 100) / 30
	c.Interest = c.Amount * dailyInterestRate * float64(daysOverdue)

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
	c.PaidAt = &now
	c.PaidAmount = &amount
	c.PaymentMethod = method
	c.UpdatedAt = now

	// Allow partial payments? For now we just mark as PAID if amount >= TotalAmount
	if amount >= c.TotalAmount {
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
return int(time.Now().Sub(c.DueDate).Hours() / 24)
}
