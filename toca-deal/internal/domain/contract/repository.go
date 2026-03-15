package contract

import "context"

type Repository interface {
	Create(ctx context.Context, contract *Contract) error
	GetByID(ctx context.Context, id string) (*Contract, error)
	GetByDealID(ctx context.Context, dealID string) ([]*Contract, error)
	Update(ctx context.Context, contract *Contract) error
	Delete(ctx context.Context, id, tenantID string) error
	List(ctx context.Context, tenantID string, status *Status) ([]*Contract, error)
}
