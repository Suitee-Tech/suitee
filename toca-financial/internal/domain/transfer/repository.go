package transfer

import (
	"context"
	"time"
)

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type SearchFilter struct {
	ContractID     string
	OwnerID        string
	BrokerID       string
	Status         string
	ReferenceMonth string
	MinAmount      *float64
	MaxAmount      *float64
	DateFrom       *time.Time
	DateTo         *time.Time
	Limit          int64
	Offset         int64
}

type RepositoryInterface interface {
	Create(ctx context.Context, t *OwnerTransfer) error
	GetByID(ctx context.Context, tenantID, id string) (*OwnerTransfer, error)
	Update(ctx context.Context, t *OwnerTransfer) error
	List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*OwnerTransfer, int64, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status Status) error
	Search(ctx context.Context, tenantID string, filter SearchFilter) ([]*OwnerTransfer, int64, error)
}
