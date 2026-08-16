package services

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type TransferService struct {
	repo     transfer.RepositoryInterface
	eventBus events.EventBus
}

// transferChargeIdentityRepository is implemented by PostgreSQL and by
// focused fakes. Keeping it optional preserves compatibility with lightweight
// repositories used outside the automatic charge-payment flow.
type transferChargeIdentityRepository interface {
	GetBySourceChargeID(ctx context.Context, tenantID, sourceChargeID string) (*transfer.OwnerTransfer, error)
	GetLegacyByContractMonth(ctx context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error)
	ClaimLegacyForCharge(ctx context.Context, item *transfer.OwnerTransfer) (bool, error)
}

type transferDeductionRepository interface {
	ApplyDeductionIdempotent(
		ctx context.Context,
		tenantID, contractID, referenceMonth string,
		detail transfer.Deduction,
	) (*transfer.OwnerTransfer, bool, error)
}

type transferVersionedRepository interface {
	UpdateIfVersion(ctx context.Context, item *transfer.OwnerTransfer, expected time.Time) (bool, error)
}

// NewTransferService cria o serviço. Sem event bus, eventos de domínio
// (transfer.processed, transfer.approved) não são publicados — útil
// para testes que não precisam observar handlers.
func NewTransferService(repo transfer.RepositoryInterface) *TransferService {
	return &TransferService{repo: repo}
}

// WithEventBus injeta o event bus depois da construção. Padrão fluent
// alinhado com rental_service — main.go pode chamar
// `service.NewTransferService(repo).WithEventBus(bus)`.
func (s *TransferService) WithEventBus(bus events.EventBus) *TransferService {
	s.eventBus = bus
	return s
}

// TransferProcessedEvent é emitido quando o repasse é marcado como
// processed (banco confirmou crédito). Trigger para toca-comm notificar
// o owner ("seu repasse de Junho/2026 foi creditado: R$ X") e para o
// frontend portal owner atualizar a lista de Meus Repasses (#457) sem
// polling.
type TransferProcessedEvent struct {
	TransferID     string    `json:"transfer_id"`
	TenantID       string    `json:"tenant_id"`
	OwnerLeadID    string    `json:"owner_lead_id"`
	ContractID     string    `json:"contract_id"`
	PropertyID     string    `json:"property_id"`
	ReferenceMonth string    `json:"reference_month"`
	GrossRent      float64   `json:"gross_rent"`
	AdminFeeAmount float64   `json:"admin_fee_amount"`
	NetAmount      float64   `json:"net_amount"`
	ProcessedAt    time.Time `json:"processed_at"`
	ProcessedBy    string    `json:"processed_by"`
}

func (e TransferProcessedEvent) EventID() string {
	return fmt.Sprintf("transfer.processed-%s-%d", e.TransferID, e.ProcessedAt.UnixNano())
}
func (e TransferProcessedEvent) Name() string         { return "transfer.processed" }
func (e TransferProcessedEvent) Payload() interface{} { return e }

// Compile-time check de aderência ao contrato events.Event.
var _ events.Event = TransferProcessedEvent{}

// EnsureMonthlyForChargePaid cria — ou recalcula o existente — um
// OwnerTransfer para a charge paga. Transferências automáticas são
// idempotentes por (tenant, source_charge_id); linhas legadas/manuais sem
// source_charge_id continuam compatíveis com a identidade mensal anterior.
//
// Aplicado para RENT e SALE: cada charge integralmente paga gera 1 Transfer
// mensal com gross = c.PaidAmount = c.TotalAmount. adminFeePct vem do
// tenant_financial_settings.AdminFeePct via TransferChargeHook
// (FASE D).
//
// Se um transfer já existir em status PENDING, recalcula o gross
// com base no PaidAmount da charge (corrige pro-rata de meses
// parciais provisionados com o valor cheio do contrato).
//
// Race-safe: em colisão (ErrTransferAlreadyExists), re-busca e
// devolve a row existente — o caller pode tratar como caso
// idempotente sem propagar erro. Retorna o transfer + booleano
// indicando se foi criado (true) ou já existia (false).
func (s *TransferService) EnsureMonthlyForChargePaid(ctx context.Context, c *charge.Charge, adminFeePct float64) (*transfer.OwnerTransfer, bool, error) {
	if c == nil {
		return nil, false, fmt.Errorf("charge is nil")
	}
	if c.Status != charge.StatusPaid || c.PaidAmount == nil {
		return nil, false, fmt.Errorf("charge must be fully paid before transfer")
	}
	if c.PaidAmount.Cents() != c.TotalAmount.Cents() {
		return nil, false, fmt.Errorf("paid amount does not match charge total")
	}
	if c.OwnerID == "" {
		return nil, false, fmt.Errorf("charge has empty owner_id; cannot create transfer")
	}
	if c.ReferenceMonth == "" {
		return nil, false, fmt.Errorf("charge has empty reference_month")
	}
	if strings.TrimSpace(c.ID) == "" {
		return nil, false, fmt.Errorf("charge has empty id")
	}
	gross := c.PaidAmount.Float()
	if gross <= 0 {
		return nil, false, fmt.Errorf("charge has non-positive paid amount")
	}

	identityRepo, supportsChargeIdentity := s.repo.(transferChargeIdentityRepository)
	if supportsChargeIdentity {
		existing, err := identityRepo.GetBySourceChargeID(ctx, c.TenantID, c.ID)
		if err != nil {
			return nil, false, err
		}
		if existing != nil {
			expectedVersion := existing.UpdatedAt
			changed, err := reconcileTransferForPaidCharge(existing, c, gross, adminFeePct, false)
			if err != nil {
				return nil, false, err
			}
			if changed {
				if err := updateTransferIfCurrent(ctx, s.repo, existing, expectedVersion); err != nil {
					return nil, false, err
				}
			}
			return existing, false, nil
		}

		// Backward compatibility: claim at most one pre-migration monthly row.
		// The claim is conditional, so concurrent payments for distinct SALE
		// installments cannot steal the same legacy transfer from each other.
		legacy, err := identityRepo.GetLegacyByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth)
		if err != nil {
			return nil, false, err
		}
		if legacy != nil {
			if _, err := reconcileTransferForPaidCharge(legacy, c, gross, adminFeePct, true); err != nil {
				return nil, false, err
			}
			claimed, err := identityRepo.ClaimLegacyForCharge(ctx, legacy)
			if err != nil {
				return nil, false, err
			}
			if claimed {
				return legacy, false, nil
			}
			// A concurrent retry may have claimed it for this same charge.
			existing, err = identityRepo.GetBySourceChargeID(ctx, c.TenantID, c.ID)
			if err != nil {
				return nil, false, err
			}
			if existing != nil {
				return existing, false, nil
			}
			// A lifecycle CAS may have changed the legacy row while an
			// out-of-transaction repair was trying to claim it. Do not create a
			// second transfer until the caller retries from the fresh revision.
			stillLegacy, err := identityRepo.GetLegacyByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth)
			if err != nil {
				return nil, false, err
			}
			if stillLegacy != nil {
				return nil, false, transfer.ErrConcurrentModification
			}
		}
	} else {
		// Compatibility for simple fakes/adapters that predate charge identity.
		existing, err := s.repo.GetByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth)
		if err != nil {
			return nil, false, err
		}
		if existing != nil {
			expectedVersion := existing.UpdatedAt
			changed, err := reconcileTransferForPaidCharge(existing, c, gross, adminFeePct, false)
			if err != nil {
				return nil, false, err
			}
			if changed {
				if err := updateTransferIfCurrent(ctx, s.repo, existing, expectedVersion); err != nil {
					return nil, false, err
				}
			}
			return existing, false, nil
		}
	}

	notes := fmt.Sprintf("Repasse automático originado pela charge %s (%s)", c.ID, c.Type)
	t := transfer.New(c.ContractID, c.OwnerID, c.PropertyID, c.TenantID, c.ReferenceMonth, gross, adminFeePct, 0, 0, nil, notes)
	t.SourceChargeID = c.ID
	err := s.repo.Create(ctx, t)
	if err != nil {
		if errors.Is(err, transfer.ErrTransferAlreadyExists) {
			var again *transfer.OwnerTransfer
			var gerr error
			if supportsChargeIdentity {
				again, gerr = identityRepo.GetBySourceChargeID(ctx, c.TenantID, c.ID)
			} else {
				again, gerr = s.repo.GetByContractMonth(ctx, c.TenantID, c.ContractID, c.ReferenceMonth)
			}
			if gerr != nil {
				return nil, false, gerr
			}
			if again == nil {
				return nil, false, fmt.Errorf("transfer identity conflicted but canonical row was not found")
			}
			expectedVersion := again.UpdatedAt
			changed, reconcileErr := reconcileTransferForPaidCharge(again, c, gross, adminFeePct, false)
			if reconcileErr != nil {
				return nil, false, reconcileErr
			}
			if changed {
				if uerr := updateTransferIfCurrent(ctx, s.repo, again, expectedVersion); uerr != nil {
					return nil, false, uerr
				}
			}
			return again, false, nil
		}
		return nil, false, err
	}
	return t, true, nil
}

func reconcileTransferForPaidCharge(existing *transfer.OwnerTransfer, c *charge.Charge, gross, adminFeePct float64, claimLegacy bool) (bool, error) {
	if existing == nil || c == nil {
		return false, fmt.Errorf("transfer and charge are required")
	}
	if existing.TenantID != c.TenantID || existing.ContractID != c.ContractID || existing.ReferenceMonth != c.ReferenceMonth {
		return false, fmt.Errorf("transfer %s does not belong to paid charge %s", existing.ID, c.ID)
	}
	if existing.OwnerID != c.OwnerID || existing.PropertyID != c.PropertyID {
		return false, fmt.Errorf("transfer %s owner/property does not match paid charge %s", existing.ID, c.ID)
	}
	if existing.SourceChargeID != "" && existing.SourceChargeID != c.ID {
		return false, fmt.Errorf("transfer %s belongs to another source charge", existing.ID)
	}
	changed := false
	if claimLegacy && existing.SourceChargeID == "" {
		existing.SourceChargeID = c.ID
		changed = true
	}
	if existing.GrossRent != gross || existing.AdminFeePercent != adminFeePct {
		if existing.Status != transfer.StatusPending {
			return false, fmt.Errorf("existing %s transfer %s has gross %.2f/fee %.2f, expected %.2f/%.2f", existing.Status, existing.ID, existing.GrossRent, existing.AdminFeePercent, gross, adminFeePct)
		}
		existing.GrossRent = gross
		existing.AdminFeePercent = adminFeePct
		existing.Calculate()
		changed = true
	}
	return changed, nil
}

func updateTransferIfCurrent(ctx context.Context, repo transfer.RepositoryInterface, item *transfer.OwnerTransfer, expected time.Time) error {
	if versioned, ok := repo.(transferVersionedRepository); ok {
		updated, err := versioned.UpdateIfVersion(ctx, item, expected)
		if err != nil {
			return err
		}
		if !updated {
			return transfer.ErrConcurrentModification
		}
		return nil
	}
	return repo.Update(ctx, item)
}

func (s *TransferService) Create(ctx context.Context, contractID, ownerID, propertyID, tenantID, referenceMonth string, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions float64, deductionDetails []transfer.Deduction, notes string) (*transfer.OwnerTransfer, error) {
	t := transfer.New(contractID, ownerID, propertyID, tenantID, referenceMonth, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions, deductionDetails, notes)
	if err := s.repo.Create(ctx, t); err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransferService) CreateIdempotent(ctx context.Context, contractID, ownerID, propertyID, tenantID, referenceMonth string, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions float64, deductionDetails []transfer.Deduction, notes string) (*transfer.OwnerTransfer, error) {
	existing, err := s.repo.GetByContractMonth(ctx, tenantID, contractID, referenceMonth)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return existing, nil
	}
	t, err := s.Create(ctx, contractID, ownerID, propertyID, tenantID, referenceMonth, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions, deductionDetails, notes)
	if err != nil {
		if errors.Is(err, transfer.ErrTransferAlreadyExists) {
			again, gerr := s.repo.GetByContractMonth(ctx, tenantID, contractID, referenceMonth)
			if gerr != nil {
				return nil, gerr
			}
			return again, nil
		}
		return nil, err
	}
	return t, nil
}

func (s *TransferService) ApplyDeduction(
	ctx context.Context,
	tenantID, contractID, referenceMonth, deductionType, description, referenceID string,
	amount float64,
) error {
	if amount <= 0 {
		return nil
	}
	amountCents := int64(math.Round(amount * 100))
	if amountCents <= 0 {
		return fmt.Errorf("deduction amount must be at least one cent")
	}
	amount = float64(amountCents) / 100
	referenceID = strings.TrimSpace(referenceID)
	if referenceID == "" {
		return fmt.Errorf("deduction reference_id is required")
	}
	detail := transfer.Deduction{
		Description: description,
		Amount:      amount,
		Type:        deductionType,
		ReferenceID: referenceID,
	}
	if atomicRepo, ok := s.repo.(transferDeductionRepository); ok {
		canonical, _, err := atomicRepo.ApplyDeductionIdempotent(ctx, tenantID, contractID, referenceMonth, detail)
		if err != nil {
			return err
		}
		if canonical == nil {
			return fmt.Errorf("pending owner transfer not found for contract %s month %s", contractID, referenceMonth)
		}
		return nil
	}

	// Compatibility for lightweight fakes/adapters. PostgreSQL implements the
	// atomic path above, which resolves reference_id globally and serializes
	// deterministic selection when multiple SALE installments share a month.
	t, err := s.repo.GetByContractMonth(ctx, tenantID, contractID, referenceMonth)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("owner transfer not found for contract %s month %s", contractID, referenceMonth)
	}
	for _, detail := range t.DeductionDetails {
		if detail.ReferenceID == referenceID {
			return nil
		}
	}
	if t.Status != transfer.StatusPending {
		return fmt.Errorf("owner transfer %s is not pending", t.ID)
	}
	expectedVersion := t.UpdatedAt
	applyTransferDeduction(t, detail)
	return updateTransferIfCurrent(ctx, s.repo, t, expectedVersion)
}

func applyTransferDeduction(item *transfer.OwnerTransfer, detail transfer.Deduction) {
	if detail.Type == "MAINTENANCE" {
		item.MaintenanceDeductions += detail.Amount
	} else {
		item.OtherDeductions += detail.Amount
	}
	item.DeductionDetails = append(item.DeductionDetails, detail)
	item.Calculate()
}

func (s *TransferService) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("transfer not found")
	}
	return t, nil
}

// Approve transitions the transfer state and persists the actor + history
// entry alongside the status change. actorLabel is the human-readable
// snapshot of the operator name at the moment of the click — captured by
// the handler from the JWT user_name claim so the audit doesn't depend on
// broker records still existing later.
func (s *TransferService) Approve(ctx context.Context, tenantID, id, actor, actorLabel string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	expectedVersion := t.UpdatedAt
	if err := t.Approve(actor, actorLabel); err != nil {
		return err
	}
	return updateTransferIfCurrent(ctx, s.repo, t, expectedVersion)
}

// Process marca o repasse como processed (banco confirmou crédito ao
// owner). Publica transfer.processed para que toca-comm notifique o
// owner via portal/email e o frontend atualize Meus Repasses (#461).
func (s *TransferService) Process(ctx context.Context, tenantID, id, actor, actorLabel string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	beforeStatus := t.Status
	expectedVersion := t.UpdatedAt
	if err := t.Process(actor, actorLabel); err != nil {
		return err
	}
	if err := updateTransferIfCurrent(ctx, s.repo, t, expectedVersion); err != nil {
		return err
	}

	// Audit (#461 + #471 — antes/depois do status do transfer).
	processedAt := time.Now()
	if t.ProcessedAt != nil {
		processedAt = *t.ProcessedAt
	}
	audit.Record(ctx, audit.Entry{
		Action:     "transfer.processed",
		EntityType: "Transfer",
		EntityID:   t.ID,
		Before:     map[string]any{"status": string(beforeStatus)},
		After: map[string]any{
			"status":       string(t.Status),
			"processed_at": processedAt,
			"processed_by": actor,
			"net_amount":   t.NetAmount,
		},
		Metadata: map[string]any{
			"actor_label":     actorLabel,
			"contract_id":     t.ContractID,
			"owner_lead_id":   t.OwnerID,
			"reference_month": t.ReferenceMonth,
		},
	})

	// Domain event — toca-comm subscriber pode emitir notification (in-app
	// + email) + push WS. Não bloqueia o Process se falhar (handler retorna
	// sucesso porque o transfer JÁ foi processado no DB — recoverable via
	// outbox/reconciliação).
	if s.eventBus != nil {
		evt := TransferProcessedEvent{
			TransferID:     t.ID,
			TenantID:       t.TenantID,
			OwnerLeadID:    t.OwnerID,
			ContractID:     t.ContractID,
			PropertyID:     t.PropertyID,
			ReferenceMonth: t.ReferenceMonth,
			GrossRent:      t.GrossRent,
			AdminFeeAmount: t.AdminFeeAmount,
			NetAmount:      t.NetAmount,
			ProcessedAt:    processedAt,
			ProcessedBy:    actor,
		}
		if pubErr := s.eventBus.PublishReliable(ctx, evt); pubErr != nil {
			log.Printf("WARN: failed to publish transfer.processed for transfer=%s: %v", t.ID, pubErr)
		}
	}

	return nil
}

func (s *TransferService) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, ownerID, status, referenceMonth, limit, offset)
}

// ListByOwnerLeadIDs é a entry point do portal cliente para Meus Repasses
// (#456). Caller (PortalTransferHandler.ListMine) resolve account_id →
// leadIDs via CrossTenantRepository.LeadIDsForAccount e passa aqui.
func (s *TransferService) ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.ListByOwnerLeadIDs(ctx, tenantID, ownerLeadIDs, filter)
}

func (s *TransferService) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}
