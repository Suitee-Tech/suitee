package collection

import (
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusActive              Status = "ACTIVE"
	StatusNegotiated          Status = "NEGOTIATED"
	StatusGuaranteeActivated  Status = "GUARANTEE_ACTIVATED"
	StatusJudicial            Status = "JUDICIAL"
	StatusResolved            Status = "RESOLVED"
)

type Action struct {
	Date        time.Time `json:"date" bson:"date"`
	Type        string    `json:"type" bson:"type"`
	Description string    `json:"description" bson:"description"`
	UserID      string    `json:"user_id" bson:"user_id"`
}

type Collection struct {
	ID               string     `json:"id" bson:"_id"`
	TenantID         string     `json:"tenant_id" bson:"tenant_id"`
	ContractID       string     `json:"contract_id" bson:"contract_id"`
	DebtorID         string     `json:"debtor_id" bson:"debtor_id"`
	DebtorName       string     `json:"debtor_name" bson:"debtor_name"`
	TotalDebt        float64    `json:"total_debt" bson:"total_debt"`
	DaysOverdue      int        `json:"days_overdue" bson:"days_overdue"`
	ChargeIDs        []string   `json:"charge_ids" bson:"charge_ids"`
	Status           Status     `json:"status" bson:"status"`
	Actions          []Action   `json:"actions" bson:"actions"`
	NegotiatedAmount *float64   `json:"negotiated_amount,omitempty" bson:"negotiated_amount,omitempty"`
	NegotiatedDate   *time.Time `json:"negotiated_date,omitempty" bson:"negotiated_date,omitempty"`
	Notes            string     `json:"notes,omitempty" bson:"notes,omitempty"`
	CreatedAt        time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at" bson:"updated_at"`
}

func New(contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string) *Collection {
	now := time.Now()
	return &Collection{
		ID:          uuid.New().String(),
		TenantID:    tenantID,
		ContractID:  contractID,
		DebtorID:    debtorID,
		DebtorName:  debtorName,
		TotalDebt:   totalDebt,
		DaysOverdue: daysOverdue,
		ChargeIDs:   chargeIDs,
		Status:      StatusActive,
		Actions:     []Action{},
		CreatedAt:   now,
		UpdatedAt:   now,
	}
}
