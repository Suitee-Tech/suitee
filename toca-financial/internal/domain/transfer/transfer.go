package transfer

import (
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusPending   Status = "PENDING"
	StatusApproved  Status = "APPROVED"
	StatusProcessed Status = "PROCESSED"
	StatusCancelled Status = "CANCELLED"
)

type Deduction struct {
	Description string  `json:"description" bson:"description"`
	Amount      float64 `json:"amount" bson:"amount"`
	Type        string  `json:"type" bson:"type"`
	ReferenceID string  `json:"reference_id,omitempty" bson:"reference_id,omitempty"`
}

type OwnerTransfer struct {
	ID                    string      `json:"id" bson:"_id"`
	TenantID              string      `json:"tenant_id" bson:"tenant_id"`
	ContractID            string      `json:"contract_id" bson:"contract_id"`
	OwnerID               string      `json:"owner_id" bson:"owner_id"`
	PropertyID            string      `json:"property_id" bson:"property_id"`
	ReferenceMonth        string      `json:"reference_month" bson:"reference_month"`
	GrossRent             float64     `json:"gross_rent" bson:"gross_rent"`
	AdminFeePercent       float64     `json:"admin_fee_percent" bson:"admin_fee_percent"`
	AdminFeeAmount        float64     `json:"admin_fee_amount" bson:"admin_fee_amount"`
	MaintenanceDeductions float64     `json:"maintenance_deductions" bson:"maintenance_deductions"`
	OtherDeductions       float64     `json:"other_deductions" bson:"other_deductions"`
	DeductionDetails      []Deduction `json:"deduction_details,omitempty" bson:"deduction_details,omitempty"`
	NetAmount             float64     `json:"net_amount" bson:"net_amount"`
	Status                Status      `json:"status" bson:"status"`
	ProcessedAt           *time.Time  `json:"processed_at,omitempty" bson:"processed_at,omitempty"`
	BankAccount           string      `json:"bank_account,omitempty" bson:"bank_account,omitempty"`
	Notes                 string      `json:"notes,omitempty" bson:"notes,omitempty"`
	CreatedAt             time.Time   `json:"created_at" bson:"created_at"`
	UpdatedAt             time.Time   `json:"updated_at" bson:"updated_at"`
}

func New(contractID, ownerID, propertyID, tenantID, referenceMonth string, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions float64, deductionDetails []Deduction, notes string) *OwnerTransfer {
	now := time.Now()
	t := &OwnerTransfer{
		ID:                    uuid.New().String(),
		TenantID:              tenantID,
		ContractID:            contractID,
		OwnerID:               ownerID,
		PropertyID:            propertyID,
		ReferenceMonth:        referenceMonth,
		GrossRent:             grossRent,
		AdminFeePercent:       adminFeePercent,
		MaintenanceDeductions: maintenanceDeductions,
		OtherDeductions:       otherDeductions,
		DeductionDetails:      deductionDetails,
		Status:                StatusPending,
		Notes:                 notes,
		CreatedAt:             now,
		UpdatedAt:             now,
	}
	t.Calculate()
	return t
}

func (t *OwnerTransfer) Calculate() {
	t.AdminFeeAmount = t.GrossRent * t.AdminFeePercent / 100
	totalDeductions := t.AdminFeeAmount + t.MaintenanceDeductions + t.OtherDeductions
	t.NetAmount = t.GrossRent - totalDeductions
}
