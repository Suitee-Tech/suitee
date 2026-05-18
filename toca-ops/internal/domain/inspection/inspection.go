package inspection

import (
	"fmt"
	"strings"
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

// Inspection types that drive lifecycle gates on the rental side. ENTRY runs
// when the tenant takes possession, EXIT is required before a contract may
// be terminated, PERIODIC is the catch-all for routine inspections during
// the lease.
const (
	TypeEntry    = "ENTRY"
	TypeExit     = "EXIT"
	TypePeriodic = "PERIODIC"
)

// Aceita também rótulos legados em português que já existem em produção.
var typeAliases = map[string]string{
	"entrada":   TypeEntry,
	"entry":     TypeEntry,
	"saida":     TypeExit,
	"saída":     TypeExit,
	"exit":      TypeExit,
	"periodic":  TypePeriodic,
	"periodica": TypePeriodic,
	"periódica": TypePeriodic,
}

func NormalizeType(t string) string {
	if t == "" {
		return ""
	}
	if mapped, ok := typeAliases[strings.ToLower(strings.TrimSpace(t))]; ok {
		return mapped
	}
	return strings.ToUpper(strings.TrimSpace(t))
}

func ValidateType(t string) error {
	switch NormalizeType(t) {
	case TypeEntry, TypeExit, TypePeriodic:
		return nil
	}
	return fmt.Errorf("invalid inspection type %q: expected ENTRY, EXIT or PERIODIC", t)
}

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
	// ReportURL aponta para o laudo (PDF) gerado/anexado ao final da vistoria.
	// O encerramento do contrato exige vistoria EXIT concluída com ReportURL preenchido.
	ReportURL string    `json:"report_url,omitempty" bson:"report_url,omitempty"`
	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`
}

func New(propertyID, contractID, inspType, inspectorID, inspectorName, tenantID string, scheduledDate time.Time) *Inspection {
	now := time.Now()
	return &Inspection{
		ID:            uuid.New().String(),
		TenantID:      tenantID,
		PropertyID:    propertyID,
		ContractID:    contractID,
		Type:          NormalizeType(inspType),
		ScheduledDate: scheduledDate,
		InspectorID:   inspectorID,
		InspectorName: inspectorName,
		Status:        StatusAgendada,
		Findings:      []Finding{},
		CreatedAt:     now,
		UpdatedAt:     now,
	}
}
