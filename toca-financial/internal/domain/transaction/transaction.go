package transaction

import (
	"time"

	"github.com/google/uuid"
)

type Type string

const (
	TypeReceita  Type = "receita"
	TypeDespesa  Type = "despesa"
	TypeRepasse  Type = "repasse"
	TypeComissao Type = "comissao"
)

type Status string

const (
	StatusPendente Status = "Pendente"
	StatusPago     Status = "Pago"
	StatusEmAtraso Status = "Em Atraso"
)

type Transaction struct {
	ID                    string     `json:"id" bson:"_id"`
	ContractID            string     `json:"contract_id" bson:"contract_id"`
	Type                  Type       `json:"type" bson:"type"`
	Description           string     `json:"description" bson:"description"`
	Value                 float64    `json:"value" bson:"value"`
	Date                  time.Time  `json:"date" bson:"date"`
	Status                Status     `json:"status" bson:"status"`
	DueDate               *time.Time `json:"due_date,omitempty" bson:"due_date,omitempty"`
	PaymentDate           *time.Time `json:"payment_date,omitempty" bson:"payment_date,omitempty"`
	PaymentMethod         string     `json:"payment_method,omitempty" bson:"payment_method,omitempty"`
	Category              string     `json:"category,omitempty" bson:"category,omitempty"`
	PayerName             string     `json:"payer_name,omitempty" bson:"payer_name,omitempty"`
	PayerKind             string     `json:"payer_kind,omitempty" bson:"payer_kind,omitempty"`
	Month                 string     `json:"month,omitempty" bson:"month,omitempty"`
	GrossValue            *float64   `json:"gross_value,omitempty" bson:"gross_value,omitempty"`
	AdminFee              *float64   `json:"admin_fee,omitempty" bson:"admin_fee,omitempty"`
	MaintenanceDeductions *float64   `json:"maintenance_deductions,omitempty" bson:"maintenance_deductions,omitempty"`
	UtilityDeductions     *float64   `json:"utility_deductions,omitempty" bson:"utility_deductions,omitempty"`
	SourceEventID         string     `json:"source_event_id,omitempty" bson:"source_event_id,omitempty"`
	TenantID              string     `json:"tenant_id" bson:"tenant_id"`
	CreatedAt             time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt             time.Time  `json:"updated_at" bson:"updated_at"`
}

func New(contractID string, txType Type, description string, value float64, date time.Time, tenantID string) *Transaction {
	now := time.Now()
	return &Transaction{
		ID:          uuid.New().String(),
		ContractID:  contractID,
		Type:        txType,
		Description: description,
		Value:       value,
		Date:        date,
		Status:      StatusPendente,
		TenantID:    tenantID,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
}

// MarkPaid records a manual baixa: the entry transitions to Pago with the
// payment date and (optionally) the method used. Idempotent if already Pago.
func (t *Transaction) MarkPaid(paymentDate time.Time, method string) {
	if t.Status == StatusPago {
		return
	}
	if paymentDate.IsZero() {
		paymentDate = time.Now()
	}
	t.Status = StatusPago
	t.PaymentDate = &paymentDate
	if method != "" {
		t.PaymentMethod = method
	}
	t.UpdatedAt = time.Now()
}

type Repository interface {
	Create(ctx interface{}, t *Transaction) error
	GetByID(ctx interface{}, id string) (*Transaction, error)
	Update(ctx interface{}, t *Transaction) error
	Delete(ctx interface{}, id, tenantID string) error
	List(ctx interface{}, tenantID string, contractID string, limit, offset int64) ([]*Transaction, int64, error)
}
