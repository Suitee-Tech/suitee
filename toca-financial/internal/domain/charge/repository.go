package charge

import "context"

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type RepositoryInterface interface {
	Create(ctx context.Context, c *Charge) error
	GetByID(ctx context.Context, id string) (*Charge, error)
	Update(ctx context.Context, c *Charge) error
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	ListOverdue(ctx context.Context, tenantID string) ([]*Charge, error)
}
