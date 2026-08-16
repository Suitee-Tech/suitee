package transfer

import (
	"errors"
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
	ID       string `json:"id" bson:"_id"`
	TenantID string `json:"tenant_id" bson:"tenant_id"`
	// SourceChargeID is the stable identity of the fully paid charge that
	// released this transfer. SALE plans may have multiple installments in the
	// same reference month, so contract+month is not a safe idempotency key.
	// Legacy/manual transfers leave it empty and retain monthly uniqueness.
	SourceChargeID        string      `json:"source_charge_id,omitempty" bson:"source_charge_id,omitempty"`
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
	ApprovedAt            *time.Time  `json:"approved_at,omitempty" bson:"approved_at,omitempty"`
	ApprovedBy            string      `json:"approved_by,omitempty" bson:"approved_by,omitempty"`
	ProcessedBy           string      `json:"processed_by,omitempty" bson:"processed_by,omitempty"`
	BankAccount           string      `json:"bank_account,omitempty" bson:"bank_account,omitempty"`
	Notes                 string      `json:"notes,omitempty" bson:"notes,omitempty"`
	// History is the append-only audit trail of state transitions
	// (created → approved → processed) plus any future cancel/reopen. UI
	// surfaces this on the repasse detail so operators can see who did what
	// and when.
	History   []HistoryEntry `json:"history,omitempty" bson:"history,omitempty"`
	CreatedAt time.Time      `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time      `json:"updated_at" bson:"updated_at"`
}

// HistoryEntry captures a single state transition on the transfer. Actor is
// the account_id pulled from the JWT context at the moment of the action;
// "system" indicates an automated/event-driven transition. ActorLabel is
// the human-readable snapshot captured at write time so the audit doesn't
// silently degrade when the operator's broker record is removed later.
type HistoryEntry struct {
	At         time.Time `json:"at" bson:"at"`
	Action     string    `json:"action" bson:"action"` // "created" | "approved" | "processed" | "cancelled"
	Actor      string    `json:"actor,omitempty" bson:"actor,omitempty"`
	ActorLabel string    `json:"actor_label,omitempty" bson:"actor_label,omitempty"`
	Note       string    `json:"note,omitempty" bson:"note,omitempty"`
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
		History:               []HistoryEntry{{At: now, Action: "created"}},
		CreatedAt:             now,
		UpdatedAt:             now,
	}
	t.Calculate()
	return t
}

// Approve transitions the transfer to APPROVED and records the actor.
// actorLabel is the human-readable snapshot of the actor at the moment of
// the action — empty is fine for legacy / internal-key callers that don't
// have a JWT name claim.
func (t *OwnerTransfer) Approve(actor, actorLabel string) error {
	if t.Status != StatusPending {
		return ErrCannotApprove
	}
	now := time.Now()
	t.Status = StatusApproved
	t.ApprovedAt = &now
	t.ApprovedBy = actor
	t.UpdatedAt = now
	t.History = append(t.History, HistoryEntry{At: now, Action: "approved", Actor: actor, ActorLabel: actorLabel})
	return nil
}

// Process marks the transfer as PROCESSED (banked) and records the actor.
func (t *OwnerTransfer) Process(actor, actorLabel string) error {
	if t.Status != StatusApproved {
		return ErrCannotProcess
	}
	now := time.Now()
	t.Status = StatusProcessed
	t.ProcessedAt = &now
	t.ProcessedBy = actor
	t.UpdatedAt = now
	t.History = append(t.History, HistoryEntry{At: now, Action: "processed", Actor: actor, ActorLabel: actorLabel})
	return nil
}

// Sentinel errors so the service can branch on cause without string-matching.
var (
	ErrCannotApprove = ownerTransferStateErr("transfer must be in PENDING status to approve")
	ErrCannotProcess = ownerTransferStateErr("transfer must be in APPROVED status to process")
)

type ownerTransferStateErr string

func (e ownerTransferStateErr) Error() string { return string(e) }

func (t *OwnerTransfer) Calculate() {
	t.AdminFeeAmount = t.GrossRent * t.AdminFeePercent / 100
	totalDeductions := t.AdminFeeAmount + t.MaintenanceDeductions + t.OtherDeductions
	t.NetAmount = t.GrossRent - totalDeductions
	if t.NetAmount < 0 {
		t.NetAmount = 0
	}
}

// OwnerBalance representa os bolsões do subledger da conta corrente do
// proprietário (seções 10.1.1 e 10.2 do compêndio): saldo total, reservado
// para despesas administradas e bloqueado. O disponível para repasse é sempre
// derivado (Total - Reservado - Bloqueado), nunca persistido separadamente,
// para evitar que reserva e disponível divirjam.
type OwnerBalance struct {
	TotalCents    int64 `json:"total_cents"`
	ReservedCents int64 `json:"reserved_cents"`
	BlockedCents  int64 `json:"blocked_cents"`
}

// AvailableCents devolve o saldo disponível para repasse, nunca negativo.
func (b OwnerBalance) AvailableCents() int64 {
	available := b.TotalCents - b.ReservedCents - b.BlockedCents
	if available < 0 {
		return 0
	}
	return available
}

// NewOwnerBalance monta o subledger validando que os bolsões não são negativos
// e que reservado + bloqueado não excedem o saldo total.
func NewOwnerBalance(totalCents, reservedCents, blockedCents int64) (OwnerBalance, error) {
	if totalCents < 0 || reservedCents < 0 || blockedCents < 0 {
		return OwnerBalance{}, errors.New("owner balance buckets cannot be negative")
	}
	if reservedCents+blockedCents > totalCents {
		return OwnerBalance{}, errors.New("reserved + blocked cannot exceed total owner balance")
	}
	return OwnerBalance{
		TotalCents:    totalCents,
		ReservedCents: reservedCents,
		BlockedCents:  blockedCents,
	}, nil
}
