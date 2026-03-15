package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

type DocumentService struct {
	repo document.RepositoryInterface
}

func NewDocumentService(repo document.RepositoryInterface) *DocumentService {
	return &DocumentService{repo: repo}
}

func (s *DocumentService) Create(ctx context.Context, d *document.Document) error {
	if d.ContractID == "" {
		return fmt.Errorf("contract_id is required")
	}
	return s.repo.Create(ctx, d)
}

func (s *DocumentService) GetByID(ctx context.Context, id string) (*document.Document, error) {
	d, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, fmt.Errorf("document not found")
	}
	return d, nil
}

func (s *DocumentService) Update(ctx context.Context, d *document.Document) error {
	existing, err := s.repo.GetByID(ctx, d.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("document not found")
	}
	d.TenantID = existing.TenantID
	d.ContractID = existing.ContractID
	d.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, d)
}

func (s *DocumentService) Delete(ctx context.Context, id, tenantID string) error {
	return s.repo.Delete(ctx, id, tenantID)
}

func (s *DocumentService) ListByContract(ctx context.Context, contractID, tenantID string) ([]*document.Document, error) {
	return s.repo.ListByContract(ctx, contractID, tenantID)
}

func (s *DocumentService) List(ctx context.Context, tenantID string, limit, offset int64) ([]*document.Document, int64, error) {
	return s.repo.List(ctx, tenantID, limit, offset)
}
