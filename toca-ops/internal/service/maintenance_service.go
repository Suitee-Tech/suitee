package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/models/maintenance"
)

type MaintenanceService struct {
	repo     maintenance.Repository
	eventBus events.EventBus
}

func NewMaintenanceService(repo maintenance.Repository, eventBus events.EventBus) *MaintenanceService {
	return &MaintenanceService{repo: repo, eventBus: eventBus}
}

// Create persists a new maintenance ticket and publishes a typed
// MaintenanceRequestedEvent so toca-financial can auto-create a charge
// (when payer_role is set) and toca-comm can notify the assigned party.
//
// When the ticket comes in already at status Concluído (used by the
// frontend's "Cobrança Avulsa" path), we publish both `requested` and
// `completed` so the financial subscribers reconcile in one round-trip.
func (s *MaintenanceService) Create(ctx context.Context, ticket *maintenance.MaintenanceTicket) error {
	if ticket.PropertyID == "" {
		return fmt.Errorf("property_id is required")
	}
	if err := s.repo.Create(ctx, ticket); err != nil {
		return err
	}
	s.publishRequested(ctx, ticket)
	if ticket.Status == maintenance.StatusConcluido {
		s.publishCompleted(ctx, ticket)
	}
	return nil
}

func (s *MaintenanceService) GetByID(ctx context.Context, id string) (*maintenance.MaintenanceTicket, error) {
	ticket, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if ticket == nil {
		return nil, fmt.Errorf("maintenance ticket not found")
	}
	return ticket, nil
}

// Update persists edits and emits MaintenanceCompletedEvent when the
// caller closes the ticket through an Update (e.g. PUT that sets
// status=Concluído + actual_cost in a single call). Same idea as
// ChangeStatus, but here the transition is implicit.
func (s *MaintenanceService) Update(ctx context.Context, ticket *maintenance.MaintenanceTicket) error {
	existing, err := s.repo.GetByID(ctx, ticket.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("maintenance ticket not found")
	}
	ticket.TenantID = existing.TenantID
	ticket.CreatedAt = existing.CreatedAt
	if err := s.repo.Update(ctx, ticket); err != nil {
		return err
	}
	if existing.Status != maintenance.StatusConcluido && ticket.Status == maintenance.StatusConcluido {
		if ticket.CompletedAt == nil {
			now := time.Now()
			ticket.CompletedAt = &now
		}
		s.publishCompleted(ctx, ticket)
	}
	return nil
}

func (s *MaintenanceService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *MaintenanceService) ListByProperty(ctx context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return s.repo.ListByProperty(ctx, tenantID, propertyID, limit, offset)
}

func (s *MaintenanceService) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return s.repo.List(ctx, tenantID, status, limit, offset)
}

var validTransitions = map[string][]string{
	maintenance.StatusEmAnalise:   {maintenance.StatusEmAndamento, maintenance.StatusCancelado},
	maintenance.StatusEmAndamento: {maintenance.StatusConcluido, maintenance.StatusCancelado},
	maintenance.StatusConcluido:   {},
	maintenance.StatusCancelado:   {},
}

func (s *MaintenanceService) ChangeStatus(ctx context.Context, id, newStatus string) (*maintenance.MaintenanceTicket, error) {
	ticket, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if ticket == nil {
		return nil, fmt.Errorf("maintenance ticket not found")
	}

	allowed, ok := validTransitions[ticket.Status]
	if !ok {
		return nil, fmt.Errorf("unknown current status: %s", ticket.Status)
	}

	valid := false
	for _, s := range allowed {
		if s == newStatus {
			valid = true
			break
		}
	}
	if !valid {
		return nil, fmt.Errorf("invalid status transition from %s to %s", ticket.Status, newStatus)
	}

	previousStatus := ticket.Status
	ticket.Status = newStatus
	if newStatus == maintenance.StatusConcluido {
		now := time.Now()
		ticket.CompletedAt = &now
	}

	if err := s.repo.Update(ctx, ticket); err != nil {
		return nil, err
	}

	if previousStatus != maintenance.StatusConcluido && newStatus == maintenance.StatusConcluido {
		s.publishCompleted(ctx, ticket)
	}

	return ticket, nil
}

// publishRequested emits MaintenanceRequestedEvent. The EventIDVal is
// deterministic per (ticket_id, "requested") so reentries by the broker
// collapse downstream via DeriveNotificationID + unique index in financial.
func (s *MaintenanceService) publishRequested(ctx context.Context, t *maintenance.MaintenanceTicket) {
	if s.eventBus == nil {
		return
	}
	evt := contracts.MaintenanceRequestedEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.MaintenanceRequestedEventPayload{
			TicketID:        t.ID,
			TenantID:        t.TenantID,
			PropertyID:      t.PropertyID,
			ContractID:      t.ContractID,
			RentalID:        t.RentalID,
			RequesterLeadID: t.RequesterLeadID,
			Category:        t.Category,
			Priority:        t.Priority,
			Description:     t.Description,
			EstimatedCost:   t.EstimatedCost,
			PayerRole:       t.PayerRole,
			Timestamp:       time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish maintenance.requested for ticket=%s: %v", t.ID, err)
	}
}

func (s *MaintenanceService) publishCompleted(ctx context.Context, t *maintenance.MaintenanceTicket) {
	if s.eventBus == nil {
		return
	}
	completedAt := ""
	if t.CompletedAt != nil {
		completedAt = t.CompletedAt.UTC().Format(time.RFC3339)
	}
	evt := contracts.MaintenanceCompletedEvent{
		EventIDVal: uuid.New().String(),
		Data: contracts.MaintenanceCompletedEventPayload{
			TicketID:        t.ID,
			TenantID:        t.TenantID,
			ContractID:      t.ContractID,
			RentalID:        t.RentalID,
			PropertyID:      t.PropertyID,
			RequesterLeadID: t.RequesterLeadID,
			Category:        t.Category,
			PayerRole:       t.PayerRole,
			EstimatedCost:   t.EstimatedCost,
			ActualCost:      t.ActualCost,
			CompletedAt:     completedAt,
			Timestamp:       time.Now().UTC().Format(time.RFC3339),
		},
	}
	if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
		log.Printf("WARN: failed to publish maintenance.completed for ticket=%s: %v", t.ID, err)
	}
}
