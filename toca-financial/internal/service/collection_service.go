package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
)

// ErrInvalidJudicial — dados do processo judicial inconsistentes (ex.:
// número CNJ malformado, status desconhecido). O handler trata como 400.
var ErrInvalidJudicial = errors.New("dados do processo judicial inválidos")

type CollectionService struct {
	repo     collection.RepositoryInterface
	eventBus events.EventBus
}

func NewCollectionService(repo collection.RepositoryInterface) *CollectionService {
	return &CollectionService{repo: repo}
}

// WithEventBus wires the publisher used by UpdateStatus. Optional — without
// it the status transitions still happen in storage, just without broadcast.
func (s *CollectionService) WithEventBus(bus events.EventBus) *CollectionService {
	s.eventBus = bus
	return s
}

func (s *CollectionService) Create(ctx context.Context, contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string) (*collection.Collection, error) {
	c := collection.New(contractID, debtorID, debtorName, tenantID, totalDebt, daysOverdue, chargeIDs)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *CollectionService) GetByID(ctx context.Context, tenantID, id string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	return c, nil
}

func (s *CollectionService) Update(ctx context.Context, c *collection.Collection) error {
	return s.repo.Update(ctx, c)
}

// UpdateStatus transitions the Collection between buckets and publishes a
// CollectionEscalatedEvent so cross-service auditors (toca-deal,
// toca-comm) can react. The transition itself is allowed only through
// this method — direct Update() calls remain available for non-status
// edits (totals, actions log) but should not be used to flip Status,
// otherwise the audit chain breaks.
func (s *CollectionService) UpdateStatus(ctx context.Context, tenantID, id string, newStatus collection.Status, escalatedBy string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	previous := c.Status
	if previous == newStatus {
		return c, nil // idempotent — no event
	}
	c.Status = newStatus
	c.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "collection.escalated",
		EntityType: "Collection",
		EntityID:   c.ID,
		Before:     map[string]any{"status": string(previous)},
		After:      map[string]any{"status": string(newStatus)},
		Metadata: map[string]any{
			"escalated_by": escalatedBy,
			"contract_id":  c.ContractID,
			"total_debt":   c.TotalDebt,
		},
	})

	if s.eventBus != nil {
		evt := contracts.CollectionEscalatedEvent{
			EventIDVal: events.DeriveNotificationID(id, "collection.escalated", string(newStatus)),
			Data: contracts.CollectionEscalatedEventPayload{
				CollectionID:   c.ID,
				ContractID:     c.ContractID,
				TenantID:       c.TenantID,
				DebtorID:       c.DebtorID,
				PreviousStatus: string(previous),
				NewStatus:      string(newStatus),
				TotalDebt:      c.TotalDebt,
				EscalatedBy:    escalatedBy,
				Timestamp:      time.Now().UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("collection.escalated: failed to publish for collection=%s: %v", c.ID, err)
		}
	}
	return c, nil
}

func (s *CollectionService) AddAction(ctx context.Context, tenantID, id string, action collection.Action) error {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if c == nil {
		return fmt.Errorf("collection not found")
	}
	return s.repo.AddAction(ctx, tenantID, id, action)
}

func (s *CollectionService) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	return s.repo.List(ctx, tenantID, status, limit, offset)
}

// SetJudicialProcess registra (ou atualiza) os metadados do processo
// judicial de uma cobrança (#448): número CNJ, vara, advogado, valor da
// causa, status e próxima audiência. Valida o CNJ e o status; grava o
// processo no metadata da Collection e — se ela ainda não estava
// JUDICIAL — escala via UpdateStatus (que publica o evento). Atualizar
// um processo já existente preserva o CreatedAt original.
func (s *CollectionService) SetJudicialProcess(ctx context.Context, tenantID, id string, jp collection.JudicialProcess, actor string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}

	if !collection.ValidateCNJ(jp.CaseNumber) {
		return nil, fmt.Errorf("%w: número CNJ %q malformado", ErrInvalidJudicial, jp.CaseNumber)
	}
	if jp.Status == "" {
		jp.Status = collection.JudicialStatusEmTramite
	}
	if !collection.ValidJudicialStatus(jp.Status) {
		return nil, fmt.Errorf("%w: status %q desconhecido", ErrInvalidJudicial, jp.Status)
	}

	now := time.Now()
	// Atualizar um processo já registrado preserva o CreatedAt original.
	if c.Judicial != nil && !c.Judicial.CreatedAt.IsZero() {
		jp.CreatedAt = c.Judicial.CreatedAt
	} else {
		jp.CreatedAt = now
	}
	jp.UpdatedAt = now
	c.Judicial = &jp
	c.Actions = append(c.Actions, collection.Action{
		Date:        now,
		Type:        "judicial_process",
		Description: fmt.Sprintf("Processo judicial %s registrado (%s)", jp.CaseNumber, jp.Status),
		UserID:      actor,
	})
	c.UpdatedAt = now
	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}

	// Escala a cobrança para JUDICIAL via UpdateStatus — que publica o
	// CollectionEscalatedEvent. Idempotente se já estava JUDICIAL.
	if c.Status != collection.StatusJudicial {
		return s.UpdateStatus(ctx, tenantID, id, collection.StatusJudicial, actor)
	}
	return c, nil
}
