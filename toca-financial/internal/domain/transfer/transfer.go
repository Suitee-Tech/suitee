package transfer

import (
	"errors"
	"math"
	"strings"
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
	// OwnerBalance is populated for allocation-aware transfers. TotalCents is
	// the complete owner payable, ReservedCents holds values collected for
	// direct liquidation/offset, and BlockedCents mirrors transfer deductions.
	// Nil identifies legacy transfers, whose net remains derived from GrossRent.
	OwnerBalance *OwnerBalance `json:"owner_balance,omitempty" bson:"owner_balance,omitempty"`
	// OwnerBalanceBase* freezes the allocation-derived economic basis. Lifecycle
	// movements never edit that basis: the current buckets are rebuilt by
	// replaying the append-only OwnerBalanceMovements over it. This makes a
	// charge-payment retry deterministic without resurrecting consumed/released
	// reserves.
	OwnerBalanceBaseTotalCents    int64                  `json:"owner_balance_base_total_cents,omitempty" bson:"owner_balance_base_total_cents,omitempty"`
	OwnerBalanceBaseReservedCents int64                  `json:"owner_balance_base_reserved_cents,omitempty" bson:"owner_balance_base_reserved_cents,omitempty"`
	OwnerBalanceMovements         []OwnerBalanceMovement `json:"owner_balance_movements,omitempty" bson:"owner_balance_movements,omitempty"`
	Status                        Status                 `json:"status" bson:"status"`
	ProcessedAt                   *time.Time             `json:"processed_at,omitempty" bson:"processed_at,omitempty"`
	ApprovedAt                    *time.Time             `json:"approved_at,omitempty" bson:"approved_at,omitempty"`
	ApprovedBy                    string                 `json:"approved_by,omitempty" bson:"approved_by,omitempty"`
	ProcessedBy                   string                 `json:"processed_by,omitempty" bson:"processed_by,omitempty"`
	SettlementJournalSourceID     string                 `json:"settlement_journal_source_id,omitempty" bson:"settlement_journal_source_id,omitempty"`
	BankAccount                   string                 `json:"bank_account,omitempty" bson:"bank_account,omitempty"`
	Notes                         string                 `json:"notes,omitempty" bson:"notes,omitempty"`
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

type OwnerBalanceMovementType string

const (
	OwnerBalanceMovementConsumeReserved OwnerBalanceMovementType = "consume_reserved"
	OwnerBalanceMovementReleaseReserved OwnerBalanceMovementType = "release_reserved"
)

// OwnerBalanceMovement is immutable economic provenance for one ManagedBill.
// ID is a deterministic command/source identity. Reusing it with a different
// bill, type or amount is rejected rather than silently treated as a retry.
type OwnerBalanceMovement struct {
	ID            string                   `json:"id" bson:"id"`
	ManagedBillID string                   `json:"managed_bill_id" bson:"managed_bill_id"`
	Type          OwnerBalanceMovementType `json:"type" bson:"type"`
	AmountCents   int64                    `json:"amount_cents" bson:"amount_cents"`
	Actor         string                   `json:"actor,omitempty" bson:"actor,omitempty"`
	At            time.Time                `json:"at" bson:"at"`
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
	ErrCannotApprove           = ownerTransferStateErr("transfer must be in PENDING status to approve")
	ErrCannotProcess           = ownerTransferStateErr("transfer must be in APPROVED status to process")
	ErrOwnerBalanceBaseChanged = ownerTransferStateErr("allocation-derived owner balance changed after managed-bill movements")
)

type ownerTransferStateErr string

func (e ownerTransferStateErr) Error() string { return string(e) }

func (t *OwnerTransfer) Calculate() {
	if t.OwnerBalance != nil {
		// Allocation-aware transfers use the owner subledger as the canonical
		// payable amount. Deductions block only the otherwise available pocket;
		// reserved obligations are never released by this calculation.
		blockedCents := amountToCents(t.MaintenanceDeductions + t.OtherDeductions)
		maxBlockedCents := t.OwnerBalance.TotalCents - t.OwnerBalance.ReservedCents
		if maxBlockedCents < 0 {
			maxBlockedCents = 0
		}
		if blockedCents > maxBlockedCents {
			blockedCents = maxBlockedCents
		}
		t.OwnerBalance.BlockedCents = blockedCents
		t.NetAmount = centsToAmount(t.OwnerBalance.AvailableCents())
		return
	}

	t.AdminFeeAmount = t.GrossRent * t.AdminFeePercent / 100
	totalDeductions := t.AdminFeeAmount + t.MaintenanceDeductions + t.OtherDeductions
	t.NetAmount = t.GrossRent - totalDeductions
	if t.NetAmount < 0 {
		t.NetAmount = 0
	}
}

// SetAllocatedOwnerBalance switches a transfer to the allocation-aware
// calculation without changing the legacy constructor signature. The exact
// admin-fee amount comes from accumulated payment allocations, so Calculate
// must not recompute it from a percentage and reintroduce rounding/base drift.
func (t *OwnerTransfer) SetAllocatedOwnerBalance(balance OwnerBalance, adminFeeCents int64) error {
	validated, err := NewOwnerBalance(balance.TotalCents, balance.ReservedCents, balance.BlockedCents)
	if err != nil {
		return err
	}
	if adminFeeCents < 0 {
		return errors.New("admin fee cannot be negative")
	}
	if err := t.rebuildAllocatedOwnerBalance(validated.TotalCents, validated.ReservedCents); err != nil {
		return err
	}
	t.AdminFeeAmount = centsToAmount(adminFeeCents)
	t.Calculate()
	return nil
}

// ApplyOwnerBalanceMovement appends one reserve consumption/release exactly
// once and derives the current buckets from the immutable allocation basis.
func (t *OwnerTransfer) ApplyOwnerBalanceMovement(movement OwnerBalanceMovement) (bool, error) {
	movement.ID = strings.TrimSpace(movement.ID)
	movement.ManagedBillID = strings.TrimSpace(movement.ManagedBillID)
	if movement.ID == "" || movement.ManagedBillID == "" || movement.AmountCents <= 0 {
		return false, errors.New("owner balance movement requires id, managed_bill_id and positive amount")
	}
	if movement.Type != OwnerBalanceMovementConsumeReserved && movement.Type != OwnerBalanceMovementReleaseReserved {
		return false, errors.New("invalid owner balance movement type")
	}
	for _, existing := range t.OwnerBalanceMovements {
		if existing.ID == movement.ID {
			if existing.ManagedBillID != movement.ManagedBillID || existing.Type != movement.Type || existing.AmountCents != movement.AmountCents {
				return false, errors.New("owner balance movement id reused with different data")
			}
			return false, nil
		}
		if existing.ManagedBillID == movement.ManagedBillID {
			return false, errors.New("managed bill already has an owner balance movement")
		}
	}
	if movement.At.IsZero() {
		movement.At = time.Now().UTC()
	} else {
		movement.At = movement.At.UTC()
	}
	if t.OwnerBalance == nil {
		return false, errors.New("owner balance movement requires an allocation-aware transfer")
	}
	baseTotal, baseReserved := t.ownerBalanceBase()
	// Rolling-deployment compatibility: older allocation-aware transfers have
	// the current balance but not the explicit immutable basis. Freeze it before
	// appending the first movement so replay validation does not mistake the
	// zero-valued missing fields for an economic change.
	previousBaseTotal, previousBaseReserved := t.OwnerBalanceBaseTotalCents, t.OwnerBalanceBaseReservedCents
	if len(t.OwnerBalanceMovements) == 0 && previousBaseTotal == 0 && previousBaseReserved == 0 {
		t.OwnerBalanceBaseTotalCents = baseTotal
		t.OwnerBalanceBaseReservedCents = baseReserved
	}
	t.OwnerBalanceMovements = append(t.OwnerBalanceMovements, movement)
	if err := t.rebuildAllocatedOwnerBalance(baseTotal, baseReserved); err != nil {
		t.OwnerBalanceMovements = t.OwnerBalanceMovements[:len(t.OwnerBalanceMovements)-1]
		t.OwnerBalanceBaseTotalCents = previousBaseTotal
		t.OwnerBalanceBaseReservedCents = previousBaseReserved
		return false, err
	}
	t.Calculate()
	t.UpdatedAt = movement.At
	t.History = append(t.History, HistoryEntry{
		At: movement.At, Action: "managed_bill_" + string(movement.Type), Actor: movement.Actor,
		Note: movement.ManagedBillID,
	})
	return true, nil
}

// ExpectedOwnerBalanceForBase replays lifecycle movements without mutating the
// transfer. When movements already exist, changing their allocation-derived
// basis fails closed.
func (t *OwnerTransfer) ExpectedOwnerBalanceForBase(baseTotalCents, baseReservedCents int64) (OwnerBalance, error) {
	if len(t.OwnerBalanceMovements) > 0 &&
		(t.OwnerBalanceBaseTotalCents != baseTotalCents || t.OwnerBalanceBaseReservedCents != baseReservedCents) {
		return OwnerBalance{}, ErrOwnerBalanceBaseChanged
	}
	if _, err := NewOwnerBalance(baseTotalCents, baseReservedCents, 0); err != nil {
		return OwnerBalance{}, err
	}
	currentTotal, currentReserved := baseTotalCents, baseReservedCents
	seen := make(map[string]OwnerBalanceMovement, len(t.OwnerBalanceMovements))
	for _, movement := range t.OwnerBalanceMovements {
		if previous, ok := seen[movement.ID]; ok {
			if previous.ManagedBillID != movement.ManagedBillID || previous.Type != movement.Type || previous.AmountCents != movement.AmountCents {
				return OwnerBalance{}, errors.New("duplicated owner balance movement has divergent data")
			}
			continue
		}
		seen[movement.ID] = movement
		for id, previous := range seen {
			if id != movement.ID && previous.ManagedBillID == movement.ManagedBillID {
				return OwnerBalance{}, errors.New("managed bill has more than one owner balance movement")
			}
		}
		switch movement.Type {
		case OwnerBalanceMovementConsumeReserved:
			currentTotal -= movement.AmountCents
			currentReserved -= movement.AmountCents
		case OwnerBalanceMovementReleaseReserved:
			currentReserved -= movement.AmountCents
		default:
			return OwnerBalance{}, errors.New("invalid persisted owner balance movement type")
		}
		if currentTotal < 0 || currentReserved < 0 {
			return OwnerBalance{}, errors.New("owner balance movements exceed the allocation-derived reserve")
		}
	}
	blocked := amountToCents(t.MaintenanceDeductions + t.OtherDeductions)
	maxBlocked := currentTotal - currentReserved
	if blocked > maxBlocked {
		blocked = maxBlocked
	}
	return NewOwnerBalance(currentTotal, currentReserved, blocked)
}

func (t *OwnerTransfer) rebuildAllocatedOwnerBalance(baseTotalCents, baseReservedCents int64) error {
	expected, err := t.ExpectedOwnerBalanceForBase(baseTotalCents, baseReservedCents)
	if err != nil {
		return err
	}
	t.OwnerBalanceBaseTotalCents = baseTotalCents
	t.OwnerBalanceBaseReservedCents = baseReservedCents
	t.OwnerBalance = &expected
	return nil
}

func (t *OwnerTransfer) ownerBalanceBase() (int64, int64) {
	if t.OwnerBalanceBaseTotalCents > 0 || t.OwnerBalanceBaseReservedCents > 0 {
		return t.OwnerBalanceBaseTotalCents, t.OwnerBalanceBaseReservedCents
	}
	// Rolling-deployment compatibility for allocation-aware rows written before
	// the immutable base fields existed. Such rows cannot yet contain movements.
	if t.OwnerBalance != nil {
		return t.OwnerBalance.TotalCents, t.OwnerBalance.ReservedCents
	}
	return 0, 0
}

func amountToCents(amount float64) int64 {
	if amount <= 0 {
		return 0
	}
	return int64(math.Round(amount * 100))
}

func centsToAmount(cents int64) float64 {
	return float64(cents) / 100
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
