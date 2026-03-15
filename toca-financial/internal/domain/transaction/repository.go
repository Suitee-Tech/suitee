package transaction

import "context"

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type RepositoryInterface interface {
	Create(ctx context.Context, t *Transaction) error
	GetByID(ctx context.Context, id string) (*Transaction, error)
	Update(ctx context.Context, t *Transaction) error
	Delete(ctx context.Context, id, tenantID string) error
	List(ctx context.Context, tenantID string, contractID string, limit, offset int64) ([]*Transaction, int64, error)
}
