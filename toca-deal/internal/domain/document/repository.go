package document

import "context"

type RepositoryInterface interface {
	Create(ctx context.Context, d *Document) error
	GetByID(ctx context.Context, id string) (*Document, error)
	Update(ctx context.Context, d *Document) error
	Delete(ctx context.Context, id, tenantID string) error
	ListByContract(ctx context.Context, contractID, tenantID string) ([]*Document, error)
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*Document, int64, error)
}
