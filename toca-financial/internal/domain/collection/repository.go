package collection

import "context"

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type RepositoryInterface interface {
	Create(ctx context.Context, c *Collection) error
	GetByID(ctx context.Context, id string) (*Collection, error)
	Update(ctx context.Context, c *Collection) error
	List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*Collection, int64, error)
	AddAction(ctx context.Context, id string, action Action) error
}
