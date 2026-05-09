package commission

import (
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusPending   Status = "PENDING"
	StatusApproved  Status = "APPROVED"
	StatusPaid      Status = "PAID"
	StatusCancelled Status = "CANCELLED"
)

type Commission struct {
	ID        string     `json:"id" bson:"_id"`
	DealID    string     `json:"deal_id" bson:"deal_id"`
	BrokerID  string     `json:"broker_id" bson:"broker_id"`
	Amount    float64    `json:"amount" bson:"amount"`
	Currency  string     `json:"currency" bson:"currency"`
	Status    Status     `json:"status" bson:"status"`
	CreatedAt time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time  `json:"updated_at" bson:"updated_at"`
	PaidAt    *time.Time `json:"paid_at,omitempty" bson:"paid_at,omitempty"`
	TenantID  string     `json:"tenant_id" bson:"tenant_id"`
}

func New(dealID, brokerID string, amount float64, tenantID string) *Commission {
	now := time.Now()
	return &Commission{
		ID:        uuid.New().String(),
		DealID:    dealID,
		BrokerID:  brokerID,
		Amount:    amount,
		Currency:  "BRL",
		Status:    StatusPending,
		CreatedAt: now,
		UpdatedAt: now,
		TenantID:  tenantID,
	}
}
