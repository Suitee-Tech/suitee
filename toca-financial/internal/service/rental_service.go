package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
)

// RentalService is the orchestration layer that creates the consolidated
// Rental aggregate when a RENT contract is signed. It DOES NOT replace
// RentalChargeConfigService — instead it composes with it: CreateFromDeal
// creates the Rental record (linking deal_id, owner_lead_id, tenant_lead_id,
// contract_id, property_id) and lets RentalChargeConfigService keep doing
// the recurring billing setup it already handles.
//
// Why a service vs adding to event_handler.go directly: the handler is
// already crowded and mixing transaction + transfer + charge + rental
// orchestration. The service keeps Rental's lifecycle isolated and
// testable, and makes future operations (close rental, rescind, transfer
// owner, etc.) straightforward to add.
type RentalService struct {
	repo     rental.Repository
	eventBus events.EventBus
}

func NewRentalService(repo rental.Repository, eventBus events.EventBus) *RentalService {
	return &RentalService{repo: repo, eventBus: eventBus}
}

// CreateFromDealInput collects every id the rental aggregate needs. Filled
// by the contract.signed event handler from the payload.
type CreateFromDealInput struct {
	TenantID, DealID, ContractID, PropertyID string
	TenantLeadID, OwnerLeadID, BrokerID      string
	StartDate, EndDate                       time.Time
	MonthlyValueCents                        int64
}

// CreateFromDeal creates a Rental and emits a `rental.created` event so
// downstream consumers (toca-comm portal notification, analytics, etc.) can
// react. Idempotent on (tenant_id, deal_id): if a Rental already exists for
// the deal, returns the existing one without re-emitting.
func (s *RentalService) CreateFromDeal(ctx context.Context, in CreateFromDealInput) (*rental.Rental, error) {
	if s == nil || s.repo == nil {
		return nil, errors.New("rental service not configured")
	}
	if existing, err := s.repo.GetByDealID(ctx, in.TenantID, in.DealID); err == nil && existing != nil {
		return existing, nil
	}

	r, err := rental.New(in.TenantID, in.DealID, in.ContractID, in.PropertyID, in.TenantLeadID, in.OwnerLeadID, in.BrokerID, in.StartDate, in.EndDate, in.MonthlyValueCents)
	if err != nil {
		return nil, fmt.Errorf("invalid rental: %w", err)
	}
	if err := s.repo.Create(ctx, r); err != nil {
		return nil, fmt.Errorf("persist rental: %w", err)
	}

	// Reliable event emission via outbox — rental.created drives the entire
	// downstream pipeline (charges, commission, notifications). Persisted to
	// events.outbox_events so a Rabbit outage doesn't lose it. Failure to
	// enqueue is logged but does not block the orchestration; consumers can
	// also recover from polling. Uses the shared contract from
	// `pkg/events/contracts` so toca-comm, analytics, etc. can subscribe
	// without importing toca-financial.
	if s.eventBus != nil {
		evt := contracts.RentalCreatedEvent{
			Data: contracts.RentalCreatedEventPayload{
				RentalID:     r.ID,
				TenantID:     r.TenantID,
				DealID:       r.DealID,
				ContractID:   r.ContractID,
				PropertyID:   r.PropertyID,
				TenantLeadID: r.TenantLeadID,
				OwnerLeadID:  r.OwnerLeadID,
				BrokerID:     r.BrokerID,
				Timestamp:    contracts.NowRFC3339(),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue rental.created event for rental=%s: %v", r.ID, err)
		}
	}

	return r, nil
}

// GetByDealID is a thin pass-through used by handlers + tests.
func (s *RentalService) GetByDealID(ctx context.Context, tenantID, dealID string) (*rental.Rental, error) {
	return s.repo.GetByDealID(ctx, tenantID, dealID)
}

// GetRentalByID returns the Rental by its own id (uuid). Used by the admin
// /rentals/:id detail endpoint; tenant-scoped at the repo level.
func (s *RentalService) GetRentalByID(ctx context.Context, tenantID, id string) (*rental.Rental, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

// ListForLead returns rentals where the lead is the tenant or owner. Used by
// LeadDetails admin UX (Phase 4) and the portal (Phase 5).
func (s *RentalService) ListForLead(ctx context.Context, tenantID, leadID string, role rental.LeadRole) ([]*rental.Rental, error) {
	return s.repo.ListByLeadID(ctx, tenantID, leadID, role)
}

// ListForLeadIDs returns rentals where any of the supplied leadIDs is the
// tenant or owner. Used by the client-portal handler that converts the
// JWT's account_id into the set of leads the user can act as.
func (s *RentalService) ListForLeadIDs(ctx context.Context, tenantID string, leadIDs []string) ([]*rental.Rental, error) {
	return s.repo.ListForLeadIDs(ctx, tenantID, leadIDs)
}

// (RentalCreatedEvent removed — moved to pkg/events/contracts/rental_events.go
// in Phase 3 so subscribers in other modules can import the contract without
// pulling in toca-financial.)
