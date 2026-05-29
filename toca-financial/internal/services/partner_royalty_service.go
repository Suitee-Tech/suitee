package services

import (
	"context"
	"errors"

	"github.com/oginoino/toca/toca-financial/internal/domain/partner_royalty"
)

// PartnerRoyaltyRepository is the minimal persistence surface the
// contract.signed pipeline needs to record franchise royalty payables.
type PartnerRoyaltyRepository interface {
	Create(ctx context.Context, pr *partner_royalty.PartnerRoyalty) error
	GetByID(ctx context.Context, tenantID, id string) (*partner_royalty.PartnerRoyalty, error)
	GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*partner_royalty.PartnerRoyalty, error)
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*partner_royalty.PartnerRoyalty, int64, error)
}

type PartnerRoyaltyService struct {
	repo PartnerRoyaltyRepository
}

func NewPartnerRoyaltyService(repo PartnerRoyaltyRepository) *PartnerRoyaltyService {
	return &PartnerRoyaltyService{repo: repo}
}

// Create records a PENDING royalty payable owed by the franchisee
// (payerTenant) to the franchisor (payeeTenant).
func (s *PartnerRoyaltyService) Create(ctx context.Context, partnershipID, dealID, contractID, payerTenant, payeeTenant string, baseAmount, percentage float64) (*partner_royalty.PartnerRoyalty, error) {
	pr := partner_royalty.New(partnershipID, dealID, contractID, payerTenant, payeeTenant, baseAmount, percentage)
	if err := s.repo.Create(ctx, pr); err != nil {
		return nil, err
	}
	return pr, nil
}

func (s *PartnerRoyaltyService) CreateFromEvent(ctx context.Context, sourceEventID, partnershipID, dealID, contractID, payerTenant, payeeTenant string, baseAmount, percentage float64) (*partner_royalty.PartnerRoyalty, error) {
	pr := partner_royalty.New(partnershipID, dealID, contractID, payerTenant, payeeTenant, baseAmount, percentage)
	pr.SourceEventID = sourceEventID
	if err := s.repo.Create(ctx, pr); err != nil {
		if errors.Is(err, partner_royalty.ErrPartnerRoyaltyAlreadyExists) && sourceEventID != "" {
			existing, gerr := s.repo.GetBySourceEventID(ctx, pr.TenantID, sourceEventID)
			if gerr != nil {
				return nil, gerr
			}
			if existing != nil {
				return existing, nil
			}
		}
		return nil, err
	}
	return pr, nil
}

func (s *PartnerRoyaltyService) GetByID(ctx context.Context, tenantID, id string) (*partner_royalty.PartnerRoyalty, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *PartnerRoyaltyService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*partner_royalty.PartnerRoyalty, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}
