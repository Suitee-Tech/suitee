package service

import (
	"context"

	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

type CommissionRepository interface {
	Create(ctx context.Context, c *commission.Commission) error
	GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error)
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status commission.Status) error
	UpdateStatusByDealID(ctx context.Context, tenantID, dealID string, status commission.Status) error
}

type CommissionService struct {
	repo CommissionRepository
}

func NewCommissionService(repo CommissionRepository) *CommissionService {
	return &CommissionService{repo: repo}
}

func (s *CommissionService) Create(ctx context.Context, dealID, brokerID string, amount float64, tenantID string) (*commission.Commission, error) {
	c := commission.New(dealID, brokerID, amount, tenantID)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *CommissionService) GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error) {
	return s.repo.GetByID(ctx, tenantID, id)
}

func (s *CommissionService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}

func (s *CommissionService) Approve(ctx context.Context, tenantID, id string) error {
	return s.repo.UpdateStatus(ctx, tenantID, id, commission.StatusApproved)
}

func (s *CommissionService) Pay(ctx context.Context, tenantID, id string) error {
	return s.repo.UpdateStatus(ctx, tenantID, id, commission.StatusPaid)
}

func (s *CommissionService) PayByDealID(ctx context.Context, tenantID, dealID string) error {
	return s.repo.UpdateStatusByDealID(ctx, tenantID, dealID, commission.StatusPaid)
}
