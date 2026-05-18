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
	if err := inspection.ValidateType(insp.Type); err != nil {
		return err
	}
	insp.Type = inspection.NormalizeType(insp.Type)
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
	if insp.Type != "" {
		if err := inspection.ValidateType(insp.Type); err != nil {
			return err
		}
		insp.Type = inspection.NormalizeType(insp.Type)
	}
	insp.TenantID = existing.TenantID
	insp.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, insp)
}

func (s *InspectionService) Delete(ctx context.Context, id string) error {
	return s.repo.Delete(ctx, id)
}

func (s *InspectionService) List(ctx context.Context, f inspection.ListFilter) ([]*inspection.Inspection, int64, error) {
	return s.repo.List(ctx, f)
}

// HasCompletedExit verifica se há vistoria de saída concluída com laudo para
// o contrato — pré-requisito para encerramento sem rescisão simplificada.
// Retorna (true, nil) somente quando existe ao menos uma EXIT em StatusConcluida
// com ReportURL preenchido.
func (s *InspectionService) HasCompletedExit(ctx context.Context, tenantID, contractID string) (bool, error) {
	if tenantID == "" || contractID == "" {
		return false, nil
	}
	list, _, err := s.repo.List(ctx, inspection.ListFilter{
		TenantID:   tenantID,
		ContractID: contractID,
		Type:       inspection.TypeExit,
		Limit:      50,
	})
	if err != nil {
		return false, err
	}
	for _, i := range list {
		if i == nil {
			continue
		}
		if i.Status == inspection.StatusConcluida && i.ReportURL != "" {
			return true, nil
		}
	}
	return false, nil
}
