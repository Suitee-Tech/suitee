package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca-core/internal/repository"
	appCtx "github.com/oginoino/toca/pkg/context"
)

type PropertyService interface {
	Create(ctx context.Context, p *property.Property) error
	GetByID(ctx context.Context, id string) (*property.Property, error)
	GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error)
	Update(ctx context.Context, p *property.Property) error
	Delete(ctx context.Context, id string) error
	UpdateStatus(ctx context.Context, id string, status property.PropertyStatus) error

	// Cross-entity linking — single source of truth
	AddInterestedLead(ctx context.Context, propertyID, leadID, source string) error
	RemoveInterestedLead(ctx context.Context, propertyID, leadID string) error
	AddCapturingBroker(ctx context.Context, propertyID string, broker property.CapturingBrokerRef) error
	AddOwner(ctx context.Context, propertyID string, owner property.OwnerRef) error
	SetActiveDeal(ctx context.Context, propertyID, dealID string) error
}

type propertyService struct {
	repo      repository.PropertyRepository
	crossRepo repository.CrossTenantRepository
}

func NewPropertyService(repo repository.PropertyRepository) PropertyService {
	return &propertyService{
		repo: repo,
	}
}

// NewPropertyServiceWithCrossRepo wires an additional repo that lets the
// service validate broker/lead IDs against `crm.*` schemas. When the cross
// repo is nil (e.g. in unit tests), the validation is silently skipped — same
// pattern as toca-deal's DealService for nil repos.
func NewPropertyServiceWithCrossRepo(repo repository.PropertyRepository, crossRepo repository.CrossTenantRepository) PropertyService {
	return &propertyService{
		repo:      repo,
		crossRepo: crossRepo,
	}
}

// validateBrokerInTenant returns nil when `crossRepo` says the broker exists
// in the given tenant, an error otherwise. Skips when crossRepo is nil.
func (s *propertyService) validateBrokerInTenant(ctx context.Context, tenantID, brokerID string) error {
	if s.crossRepo == nil || brokerID == "" {
		return nil
	}
	ok, err := s.crossRepo.BrokerExists(ctx, tenantID, brokerID)
	if err != nil {
		return fmt.Errorf("validating capturing broker: %w", err)
	}
	if !ok {
		return fmt.Errorf("invalid capturing broker for tenant: broker %s not found", brokerID)
	}
	return nil
}

// validateLeadInTenant — same idea as above but for owner-lead ids.
func (s *propertyService) validateLeadInTenant(ctx context.Context, tenantID, leadID string) error {
	if s.crossRepo == nil || leadID == "" {
		return nil
	}
	ok, err := s.crossRepo.LeadExists(ctx, tenantID, leadID)
	if err != nil {
		return fmt.Errorf("validating owner lead: %w", err)
	}
	if !ok {
		return fmt.Errorf("invalid owner for tenant: lead %s not found", leadID)
	}
	return nil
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

	// Phase 1 captação gate: when the create payload already includes
	// capturing_brokers/owners, every referenced ID must belong to the same
	// tenant. Without this, a tenant could attach a foreign broker/lead by
	// forging an id at creation time.
	for _, cb := range p.CapturingBrokers {
		if err := s.validateBrokerInTenant(ctx, tenantID, cb.ID); err != nil {
			return err
		}
	}
	for _, ow := range p.Owners {
		if err := s.validateLeadInTenant(ctx, tenantID, ow.ID); err != nil {
			return err
		}
	}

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

// AddInterestedLead adds a lead to the property's interested leads list (idempotent).
func (s *propertyService) AddInterestedLead(ctx context.Context, propertyID, leadID, source string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	// Check for duplicates
	for _, il := range p.InterestedLeads {
		if il.LeadID == leadID {
			return nil // already registered, idempotent
		}
	}
	p.InterestedLeads = append(p.InterestedLeads, property.InterestedLeadRef{
		LeadID:       leadID,
		InterestedAt: time.Now(),
		Source:       source,
	})
	return s.Update(ctx, p)
}

// RemoveInterestedLead removes a lead from the property's interested leads list.
func (s *propertyService) RemoveInterestedLead(ctx context.Context, propertyID, leadID string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	filtered := p.InterestedLeads[:0]
	for _, il := range p.InterestedLeads {
		if il.LeadID != leadID {
			filtered = append(filtered, il)
		}
	}
	p.InterestedLeads = filtered
	return s.Update(ctx, p)
}

// AddCapturingBroker adds a capturing broker to the property (idempotent by broker ID).
func (s *propertyService) AddCapturingBroker(ctx context.Context, propertyID string, broker property.CapturingBrokerRef) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	// Validate the broker belongs to the same tenant as the property — the
	// property fetch above already verified the property is in this tenant
	// (s.GetByID is tenant-scoped).
	if err := s.validateBrokerInTenant(ctx, p.TenantID, broker.ID); err != nil {
		return err
	}
	for _, cb := range p.CapturingBrokers {
		if cb.ID == broker.ID {
			return nil // already registered, idempotent
		}
	}
	if broker.CapturedAt.IsZero() {
		broker.CapturedAt = time.Now()
	}
	p.CapturingBrokers = append(p.CapturingBrokers, broker)
	return s.Update(ctx, p)
}

// AddOwner adds an owner to the property's owners list (idempotent by owner ID).
func (s *propertyService) AddOwner(ctx context.Context, propertyID string, owner property.OwnerRef) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	if err := s.validateLeadInTenant(ctx, p.TenantID, owner.ID); err != nil {
		return err
	}
	for _, o := range p.Owners {
		if o.ID == owner.ID {
			return nil // already registered, idempotent
		}
	}
	if owner.Since.IsZero() {
		owner.Since = time.Now()
	}
	p.Owners = append(p.Owners, owner)
	return s.Update(ctx, p)
}

// SetActiveDeal sets or clears the active deal reference on a property.
func (s *propertyService) SetActiveDeal(ctx context.Context, propertyID, dealID string) error {
	p, err := s.GetByID(ctx, propertyID)
	if err != nil {
		return err
	}
	p.ActiveDealID = dealID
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
