package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type TransferService struct {
	repo     transfer.RepositoryInterface
	eventBus events.EventBus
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

func (s *TransferService) Create(ctx context.Context, contractID, ownerID, propertyID, tenantID, referenceMonth string, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions float64, deductionDetails []transfer.Deduction, notes string) (*transfer.OwnerTransfer, error) {
	t := transfer.New(contractID, ownerID, propertyID, tenantID, referenceMonth, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions, deductionDetails, notes)
	if err := s.repo.Create(ctx, t); err != nil {
		return nil, err
	}
	return t, nil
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
	if err := t.Approve(actor, actorLabel); err != nil {
		return err
	}
	return s.repo.Update(ctx, t)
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
	if err := t.Process(actor, actorLabel); err != nil {
		return err
	}
	if err := s.repo.Update(ctx, t); err != nil {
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
