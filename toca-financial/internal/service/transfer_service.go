package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type TransferService struct {
	repo transfer.RepositoryInterface
}

func NewTransferService(repo transfer.RepositoryInterface) *TransferService {
	return &TransferService{repo: repo}
}

func (s *TransferService) Create(ctx context.Context, contractID, ownerID, propertyID, tenantID, referenceMonth string, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions float64, deductionDetails []transfer.Deduction, notes string) (*transfer.OwnerTransfer, error) {
	t := transfer.New(contractID, ownerID, propertyID, tenantID, referenceMonth, grossRent, adminFeePercent, maintenanceDeductions, otherDeductions, deductionDetails, notes)
	if err := s.repo.Create(ctx, t); err != nil {
		return nil, err
	}
	return t, nil
}

func (s *TransferService) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if t == nil {
		return nil, fmt.Errorf("transfer not found")
	}
	return t, nil
}

func (s *TransferService) Approve(ctx context.Context, tenantID, id string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	if t.Status != transfer.StatusPending {
		return fmt.Errorf("transfer must be in PENDING status to approve")
	}
	return s.repo.UpdateStatus(ctx, tenantID, id, transfer.StatusApproved)
}

func (s *TransferService) Process(ctx context.Context, tenantID, id string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	if t.Status != transfer.StatusApproved {
		return fmt.Errorf("transfer must be in APPROVED status to process")
	}
	return s.repo.UpdateStatus(ctx, tenantID, id, transfer.StatusProcessed)
}

func (s *TransferService) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, ownerID, status, referenceMonth, limit, offset)
}

func (s *TransferService) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}
