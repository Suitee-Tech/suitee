package service

import (
	"context"
	"errors"
	"log"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	"github.com/oginoino/toca-core/internal/repository"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

type PartnershipService struct {
	repo     repository.PartnershipRepository
	eventBus events.EventBus
}

func NewPartnershipService(repo repository.PartnershipRepository) *PartnershipService {
	return &PartnershipService{
		repo: repo,
	}
}

// SetEventBus wires the event bus used to publish partnership.invited /
// partnership.accepted events for downstream services (toca-comm notifies the
// involved companies). Optional — when nil, publish calls are skipped and the
// partnership lifecycle works as before. Kept as a setter (mirroring
// propertyService.SetEventBus) so existing call sites keep compiling.
func (s *PartnershipService) SetEventBus(bus events.EventBus) {
	s.eventBus = bus
}

func (s *PartnershipService) CreatePartnership(ctx context.Context, p *partnership.Partnership) error {
	if err := p.Validate(); err != nil {
		return err
	}
	// core.partnerships.id is a UUID PRIMARY KEY with no DB default, and the
	// request DTO does not carry an ID — generate one here, otherwise the
	// INSERT fails with "invalid input syntax for type uuid" and every
	// POST /partnerships returns 500.
	if p.ID == "" {
		p.ID = uuid.New().String()
	}
	p.Status = partnership.PartnershipStatusPending
	p.CreatedAt = time.Now()
	p.UpdatedAt = time.Now()

	// Add initial audit log
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "created",
		UserID:    p.RequesterID,
		Timestamp: time.Now(),
		Details:   "Partnership created",
	})

	if err := s.repo.Create(ctx, p); err != nil {
		return err
	}

	// Emit partnership.invited so toca-comm can notify the target company's
	// administrator. Failure to enqueue is logged but does not fail the
	// request — the partnership is already persisted and the target company
	// can still see the pending invite via the API.
	if s.eventBus != nil {
		evt := contracts.PartnershipInvitedEvent{
			Data: contracts.PartnershipInvitedEventPayload{
				PartnershipID: p.ID,
				RequesterID:   p.RequesterID,
				TargetID:      p.TargetID,
				Type:          string(p.Type),
				CreatedAt:     p.CreatedAt.UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue partnership.invited event for partnership=%s: %v", p.ID, err)
		}
	}

	return nil
}

func (s *PartnershipService) GetPartnership(ctx context.Context, id string) (*partnership.Partnership, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *PartnershipService) ListPartnerships(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	return s.repo.List(ctx, filter)
}

// AcceptPartnership transitions a pending partnership to active. Only the
// TARGET company (the invited party) may accept. On success it publishes
// partnership.accepted so toca-comm notifies the requester company.
func (s *PartnershipService) AcceptPartnership(ctx context.Context, id, actorTenantID, userID string) (*partnership.Partnership, error) {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, errors.New("partnership not found")
	}
	if actorTenantID == "" || actorTenantID != p.TargetID {
		return nil, errors.New("access denied")
	}
	if p.Status != partnership.PartnershipStatusPending {
		return nil, errors.New("partnership is not pending")
	}

	now := time.Now()
	p.Status = partnership.PartnershipStatusActive
	p.UpdatedAt = now
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "accepted",
		UserID:    userID,
		Timestamp: now,
		Details:   "Partnership invitation accepted",
	})

	if err := s.repo.Update(ctx, p); err != nil {
		return nil, err
	}

	// Notify the requester company that the invite was accepted. Best-effort:
	// a publish failure is logged but does not fail the accept.
	if s.eventBus != nil {
		evt := contracts.PartnershipAcceptedEvent{
			Data: contracts.PartnershipAcceptedEventPayload{
				PartnershipID: p.ID,
				RequesterID:   p.RequesterID,
				TargetID:      p.TargetID,
				Type:          string(p.Type),
				AcceptedAt:    now.UTC().Format(time.RFC3339),
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Printf("WARN: failed to enqueue partnership.accepted event for partnership=%s: %v", p.ID, err)
		}
	}

	return p, nil
}

// RejectPartnership transitions a pending partnership to inactive. Only the
// TARGET company (the invited party) may reject. No event is published on
// reject.
func (s *PartnershipService) RejectPartnership(ctx context.Context, id, actorTenantID, userID string) (*partnership.Partnership, error) {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, errors.New("partnership not found")
	}
	if actorTenantID == "" || actorTenantID != p.TargetID {
		return nil, errors.New("access denied")
	}
	if p.Status != partnership.PartnershipStatusPending {
		return nil, errors.New("partnership is not pending")
	}

	now := time.Now()
	p.Status = partnership.PartnershipStatusInactive
	p.UpdatedAt = now
	p.AuditLogs = append(p.AuditLogs, partnership.AuditLog{
		Action:    "rejected",
		UserID:    userID,
		Timestamp: now,
		Details:   "Partnership invitation rejected",
	})

	if err := s.repo.Update(ctx, p); err != nil {
		return nil, err
	}

	return p, nil
}

func (s *PartnershipService) UpdateFinancialConfig(ctx context.Context, id string, config partnership.FinancialConfig, userID, actorTenantID string) error {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if p == nil {
		return errors.New("partnership not found")
	}
	if actorTenantID == "" || (p.RequesterID != actorTenantID && p.TargetID != actorTenantID) {
		return errors.New("access denied")
	}

	p.FinancialConfig = config
	p.UpdatedAt = time.Now()

	log := partnership.AuditLog{
		Action:    "updated_financial_config",
		UserID:    userID,
		Timestamp: time.Now(),
		Details:   "Financial configuration updated",
	}
	if err := s.repo.AddAuditLog(ctx, id, log); err != nil {
		return err
	}

	return s.repo.Update(ctx, p)
}

func (s *PartnershipService) UpdatePermissions(ctx context.Context, id string, permissions []partnership.Permission, userID, actorTenantID string) error {
	p, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if p == nil {
		return errors.New("partnership not found")
	}
	if actorTenantID == "" || (p.RequesterID != actorTenantID && p.TargetID != actorTenantID) {
		return errors.New("access denied")
	}

	p.Permissions = permissions
	p.UpdatedAt = time.Now()

	log := partnership.AuditLog{
		Action:    "updated_permissions",
		UserID:    userID,
		Timestamp: time.Now(),
		Details:   "Permissions updated",
	}
	if err := s.repo.AddAuditLog(ctx, id, log); err != nil {
		return err
	}

	return s.repo.Update(ctx, p)
}

// CheckPermission verifies if a partnership allows a specific action
func (s *PartnershipService) CheckPermission(ctx context.Context, requesterID, targetID string, scope partnership.PermissionScope, access partnership.AccessLevel) (bool, error) {
	// Find active partnership
	partnerships, err := s.repo.List(ctx, map[string]interface{}{
		"requester_id": requesterID,
		"target_id":    targetID,
		"status":       partnership.PartnershipStatusActive,
	})
	if err != nil {
		return false, err
	}

	if len(partnerships) == 0 {
		return false, nil
	}

	// Check if any partnership grants the permission
	for _, p := range partnerships {
		for _, perm := range p.Permissions {
			if perm.Scope == scope && perm.AccessLevel == access {
				return true, nil
			}
		}
	}

	return false, nil
}
