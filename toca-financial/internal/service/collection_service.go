package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
)

type CollectionService struct {
	repo collection.RepositoryInterface
}

func NewCollectionService(repo collection.RepositoryInterface) *CollectionService {
	return &CollectionService{repo: repo}
}

func (s *CollectionService) Create(ctx context.Context, contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string) (*collection.Collection, error) {
	c := collection.New(contractID, debtorID, debtorName, tenantID, totalDebt, daysOverdue, chargeIDs)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *CollectionService) GetByID(ctx context.Context, id string) (*collection.Collection, error) {
	c, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("collection not found")
	}
	return c, nil
}

func (s *CollectionService) Update(ctx context.Context, c *collection.Collection) error {
	existing, err := s.repo.GetByID(ctx, c.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("collection not found")
	}
	c.TenantID = existing.TenantID
	c.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, c)
}

func (s *CollectionService) AddAction(ctx context.Context, id string, action collection.Action) error {
	c, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return err
	}
	if c == nil {
		return fmt.Errorf("collection not found")
	}
	return s.repo.AddAction(ctx, id, action)
}

func (s *CollectionService) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	return s.repo.List(ctx, tenantID, status, limit, offset)
}
