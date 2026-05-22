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

// Finding representa um item do checklist da vistoria (por cômodo). O
// frontend (#432) cria um Finding por linha do checklist; o upload de
// fotos (#440) anexa URLs em Photos. Issue #440 introduz o campo ID
// — UUID estável para localizar a Finding via URL sem depender do
// índice no array (que muda quando o operador reordena/remove linhas).
type Finding struct {
	// ID estável (UUID). Findings legadas sem ID ganham um na primeira
	// chamada de EnsureIDs() antes do upload acontecer — caller
	// (InspectionService.UploadFindingPhotos) é responsável por chamar
	// EnsureIDs antes de qualquer mutação.
	ID          string   `json:"id" bson:"id"`
	Room        string   `json:"room" bson:"room"`
	Description string   `json:"description" bson:"description"`
	Condition   string   `json:"condition" bson:"condition"`
	// Notes guarda observação livre por item — separado de Description
	// (que é o nome do item) e de Inspection.Notes (que é o resumo da
	// vistoria inteira). Issue #432.
	Notes string `json:"notes,omitempty" bson:"notes,omitempty"`
	// Photos guarda URLs das fotos principais (1920px JPEG).
	Photos []string `json:"photos" bson:"photos"`
	// Thumbnails guarda URLs versões reduzidas (320px JPEG q75) — uma
	// por índice de Photos (ordem preservada). Frontend usa pra
	// renderizar grids sem baixar a foto cheia (~50KB vs ~500KB por
	// thumbnail vs photo). Issue #440. Para Findings legadas sem
	// thumbnails, o frontend faz fallback graceful para Photos.
	Thumbnails []string `json:"thumbnails,omitempty" bson:"thumbnails,omitempty"`
}

// EnsureIDs garante que toda Finding em `findings` tenha um ID,
// assignando UUID quando vazio. Sem ID, o handler de upload não
// consegue rotear photo para a Finding certa. Idempotente: chamadas
// repetidas não alteram findings que já têm ID.
func EnsureIDs(findings []Finding) []Finding {
	out := make([]Finding, len(findings))
	copy(out, findings)
	for i := range out {
		if out[i].ID == "" {
			out[i].ID = uuid.New().String()
		}
	}
	return out
}

// FindFindingIndex localiza uma Finding pelo ID na slice e devolve o
// índice. Retorna -1 quando não encontrada.
func FindFindingIndex(findings []Finding, id string) int {
	for i := range findings {
		if findings[i].ID == id {
			return i
		}
	}
	return -1
}

// Deduction records a single deductible item discovered during the EXIT
// vistoria. Each entry becomes a Charge type=OTHER in toca-financial when
// the operator submits the list (see InspectionService.RecordDeductions).
// Only relevant for Type=EXIT inspections — ENTRY/PERIODIC ignore this field.
type Deduction struct {
	Room            string   `json:"room" bson:"room"`
	Description     string   `json:"description" bson:"description"`
	Amount          float64  `json:"amount" bson:"amount"`
	EvidencePhotos  []string `json:"evidence_photos,omitempty" bson:"evidence_photos,omitempty"`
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
	ReportURL string `json:"report_url,omitempty" bson:"report_url,omitempty"`
	// Deductions are EXIT-only and drive the security-deposit acerto in
	// toca-financial. Populated through InspectionService.RecordDeductions.
	Deductions []Deduction `json:"deductions,omitempty" bson:"deductions,omitempty"`
	CreatedAt  time.Time   `json:"created_at" bson:"created_at"`
	UpdatedAt  time.Time   `json:"updated_at" bson:"updated_at"`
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
