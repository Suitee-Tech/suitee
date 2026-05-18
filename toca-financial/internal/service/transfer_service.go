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

// Approve transitions the transfer state and persists the actor + history
// entry alongside the status change. actorLabel is the human-readable
// snapshot of the operator name at the moment of the click — captured by
// the handler from the JWT user_name claim so the audit doesn't depend on
// broker records still existing later.
func (s *TransferService) Approve(ctx context.Context, tenantID, id, actor, actorLabel string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	if err := t.Approve(actor, actorLabel); err != nil {
		return err
	}
	return s.repo.Update(ctx, t)
}

func (s *TransferService) Process(ctx context.Context, tenantID, id, actor, actorLabel string) error {
	t, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if t == nil {
		return fmt.Errorf("transfer not found")
	}
	if err := t.Process(actor, actorLabel); err != nil {
		return err
	}
	return s.repo.Update(ctx, t)
}

func (s *TransferService) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, ownerID, status, referenceMonth, limit, offset)
}

// ListByOwnerLeadIDs é a entry point do portal cliente para Meus Repasses
// (#456). Caller (PortalTransferHandler.ListMine) resolve account_id →
// leadIDs via CrossTenantRepository.LeadIDsForAccount e passa aqui.
func (s *TransferService) ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.ListByOwnerLeadIDs(ctx, tenantID, ownerLeadIDs, filter)
}

func (s *TransferService) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}
