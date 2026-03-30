package transfer

import "context"

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type RepositoryInterface interface {
	Create(ctx context.Context, t *OwnerTransfer) error
	GetByID(ctx context.Context, tenantID, id string) (*OwnerTransfer, error)
	Update(ctx context.Context, t *OwnerTransfer) error
	List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*OwnerTransfer, int64, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status Status) error
}
