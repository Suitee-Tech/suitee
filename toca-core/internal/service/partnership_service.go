package service

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	"github.com/oginoino/toca-core/internal/repository"
)

type PartnershipService struct {
	repo repository.PartnershipRepository
}

func NewPartnershipService(repo repository.PartnershipRepository) *PartnershipService {
	return &PartnershipService{
		repo: repo,
	}
}

func (s *PartnershipService) CreatePartnership(ctx context.Context, p *partnership.Partnership) error {
	if err := p.Validate(); err != nil {
		return err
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

	return s.repo.Create(ctx, p)
}

func (s *PartnershipService) GetPartnership(ctx context.Context, id string) (*partnership.Partnership, error) {
	return s.repo.GetByID(ctx, id)
}

func (s *PartnershipService) ListPartnerships(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	return s.repo.List(ctx, filter)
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
