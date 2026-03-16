package inspection

import (
	"time"

	"github.com/google/uuid"
)

const (
	StatusAgendada    = "Agendada"
	StatusEmAndamento = "Em Andamento"
	StatusConcluida   = "Concluída"
	StatusCancelada   = "Cancelada"
)

const (
	ConditionBom     = "Bom"
	ConditionRegular = "Regular"
	ConditionRuim    = "Ruim"
)

type Finding struct {
	Room        string   `json:"room" bson:"room"`
	Description string   `json:"description" bson:"description"`
	Condition   string   `json:"condition" bson:"condition"`
	Photos      []string `json:"photos" bson:"photos"`
}

type Inspection struct {
	ID            string     `json:"id" bson:"_id"`
	TenantID      string     `json:"tenant_id" bson:"tenant_id"`
	PropertyID    string     `json:"property_id" bson:"property_id"`
	ContractID    string     `json:"contract_id" bson:"contract_id"`
	Type          string     `json:"type" bson:"type"`
	ScheduledDate time.Time  `json:"scheduled_date" bson:"scheduled_date"`
	CompletedDate *time.Time `json:"completed_date,omitempty" bson:"completed_date,omitempty"`
	InspectorID   string     `json:"inspector_id" bson:"inspector_id"`
	InspectorName string     `json:"inspector_name" bson:"inspector_name"`
	Status        string     `json:"status" bson:"status"`
	Findings      []Finding  `json:"findings" bson:"findings"`
	Notes         string     `json:"notes" bson:"notes"`
	CreatedAt     time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt     time.Time  `json:"updated_at" bson:"updated_at"`
}

func New(propertyID, contractID, inspType, inspectorID, inspectorName, tenantID string, scheduledDate time.Time) *Inspection {
	now := time.Now()
	return &Inspection{
		ID:            uuid.New().String(),
		TenantID:      tenantID,
		PropertyID:    propertyID,
		ContractID:    contractID,
		Type:          inspType,
		ScheduledDate: scheduledDate,
		InspectorID:   inspectorID,
		InspectorName: inspectorName,
		Status:        StatusAgendada,
		Findings:      []Finding{},
		CreatedAt:     now,
		UpdatedAt:     now,
	}
}
