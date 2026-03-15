package service

import (
	"context"

	"fmt"
	
	appCtx "github.com/oginoino/toca-core/internal/domain/core/context"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca-core/internal/repository"
)

type PropertyService interface {
	Create(ctx context.Context, p *property.Property) error
	GetByID(ctx context.Context, id string) (*property.Property, error)
	GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error)
	Update(ctx context.Context, p *property.Property) error
	Delete(ctx context.Context, id string) error
	UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error
}

type propertyService struct {
	repo repository.PropertyRepository
}

func NewPropertyService(repo repository.PropertyRepository) PropertyService {
	return &propertyService{
		repo: repo,
	}
}

func (s *propertyService) Create(ctx context.Context, p *property.Property) error {
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		// Fallback to AccountID if TenantID is not present (e.g. single user mode)
		tenantID, err = appCtx.GetAccountID(ctx)
		if err != nil {
			return fmt.Errorf("tenant identification failed: %w", err)
		}
	}
	p.TenantID = tenantID
	return s.repo.Create(ctx, p)
}

func (s *propertyService) GetByID(ctx context.Context, id string) (*property.Property, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	return s.repo.GetByID(ctx, id, tenantID)
}

func (s *propertyService) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	filter.TenantID = tenantID
	return s.repo.GetAll(ctx, filter)
}

func (s *propertyService) Update(ctx context.Context, p *property.Property) error {
	tenantID, err := appCtx.GetTenantID(ctx)
	if err != nil {
		tenantID, err = appCtx.GetAccountID(ctx)
		if err != nil {
			return fmt.Errorf("tenant identification failed: %w", err)
		}
	}
	
	// Ensure we are updating a property that belongs to this tenant
	// Also ensure p.TenantID matches context to prevent moving property to another tenant
	p.TenantID = tenantID
	
	return s.repo.Update(ctx, p)
}

func (s *propertyService) Delete(ctx context.Context, id string) error {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" {
		tenantID, _ = appCtx.GetAccountID(ctx)
	}
	return s.repo.Delete(ctx, id, tenantID)
}

func (s *propertyService) UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error {
	p, err := s.GetByID(ctx, id)
	if err != nil {
		return err
	}
	
	if !isValidTransition(p.Status, status) {
		return fmt.Errorf("invalid status transition from %s to %s", p.Status, status)
	}
	
	p.Status = status
	return s.Update(ctx, p)
}

func isValidTransition(current, next property.PropertyStatus) bool {
	// If it's the same status, it's valid (idempotency)
	if current == next {
		return true
	}

	// Admin can force inactive from anywhere
	if next == property.PropertyStatusInactive {
		return true
	}

	switch current {
	case property.PropertyStatusProspecting:
		return next == property.PropertyStatusInPortfolio
		
	case property.PropertyStatusInPortfolio:
		return next == property.PropertyStatusPublished || next == property.PropertyStatusProspecting

	case property.PropertyStatusPublished:
		return next == property.PropertyStatusAttending || next == property.PropertyStatusInPortfolio

	case property.PropertyStatusAttending:
		return next == property.PropertyStatusNegotiating || next == property.PropertyStatusPublished

	case property.PropertyStatusNegotiating:
		return next == property.PropertyStatusProposal || next == property.PropertyStatusAttending

	case property.PropertyStatusProposal:
		return next == property.PropertyStatusAnalysis || next == property.PropertyStatusNegotiating

	case property.PropertyStatusAnalysis:
		return next == property.PropertyStatusContract || next == property.PropertyStatusProposal || next == property.PropertyStatusPublished // Rejected

	case property.PropertyStatusContract:
		return next == property.PropertyStatusRented || next == property.PropertyStatusSold || next == property.PropertyStatusAnalysis

	case property.PropertyStatusRented:
		return next == property.PropertyStatusAdministered

	case property.PropertyStatusAdministered:
		return next == property.PropertyStatusRescission

	case property.PropertyStatusRescission:
		return next == property.PropertyStatusAvailable

	case property.PropertyStatusAvailable:
		return next == property.PropertyStatusInPortfolio || next == property.PropertyStatusPublished
		
	case property.PropertyStatusSold:
		return false // End state

	case property.PropertyStatusInactive:
		return next == property.PropertyStatusInPortfolio // Reactivation
		
	default:
		return false
	}
}
