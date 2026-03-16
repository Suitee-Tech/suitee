package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-ops/internal/domain/inspection"
)

type InspectionService struct {
	repo inspection.Repository
}

func NewInspectionService(repo inspection.Repository) *InspectionService {
	return &InspectionService{repo: repo}
}

func (s *InspectionService) Create(ctx context.Context, insp *inspection.Inspection) error {
	if insp.PropertyID == "" {
		return fmt.Errorf("property_id is required")
	}
	return s.repo.Create(ctx, insp)
}

func (s *InspectionService) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	insp, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if insp == nil {
		return nil, fmt.Errorf("inspection not found")
	}
	return insp, nil
}

func (s *InspectionService) Update(ctx context.Context, insp *inspection.Inspection) error {
	existing, err := s.repo.GetByID(ctx, insp.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("inspection not found")
	}
	insp.TenantID = existing.TenantID
	insp.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, insp)
}

func (s *InspectionService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *InspectionService) List(ctx context.Context, tenantID, propertyID, status string, limit, offset int64) ([]*inspection.Inspection, int64, error) {
	return s.repo.List(ctx, tenantID, propertyID, status, limit, offset)
}
