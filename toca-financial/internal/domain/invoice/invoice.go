package invoice

import (
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusDraft     Status = "DRAFT"
	StatusIssued    Status = "ISSUED"
	StatusPaid      Status = "PAID"
	StatusOverdue   Status = "OVERDUE"
	StatusCancelled Status = "CANCELLED"
)

type Type string

const (
	TypeRent  Type = "RENT"
	TypeSale  Type = "SALE"
	TypeFee   Type = "FEE"
	TypeOther Type = "OTHER"
)

type Invoice struct {
	ID          string     `json:"id" bson:"_id"`
	ReferenceID string     `json:"reference_id" bson:"reference_id"` // DealID or ContractID
	PayerID     string     `json:"payer_id" bson:"payer_id"`         // PartyID
	Amount      float64    `json:"amount" bson:"amount"`
	Currency    string     `json:"currency" bson:"currency"`
	DueDate     time.Time  `json:"due_date" bson:"due_date"`
	Status      Status     `json:"status" bson:"status"`
	Type        Type       `json:"type" bson:"type"`
	CreatedAt   time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at" bson:"updated_at"`
	PaidAt      *time.Time `json:"paid_at,omitempty" bson:"paid_at,omitempty"`
	TenantID    string     `json:"tenant_id" bson:"tenant_id"`
}

func New(referenceID, payerID string, amount float64, dueDate time.Time, invType Type, tenantID string) *Invoice {
	now := time.Now()
	return &Invoice{
		ID:          uuid.New().String(),
		ReferenceID: referenceID,
		PayerID:     payerID,
		Amount:      amount,
		Currency:    "BRL",
		DueDate:     dueDate,
		Status:      StatusDraft,
		Type:        invType,
		CreatedAt:   now,
		UpdatedAt:   now,
		TenantID:    tenantID,
	}
}
