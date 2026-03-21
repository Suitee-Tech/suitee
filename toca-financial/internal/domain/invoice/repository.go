package invoice

import "context"

type Repository interface {
	Create(ctx context.Context, invoice *Invoice) error
	GetByID(ctx context.Context, id string) (*Invoice, error)
	GetByReferenceID(ctx context.Context, referenceID string) ([]*Invoice, error)
	Update(ctx context.Context, invoice *Invoice) error
	List(ctx context.Context, tenantID string, status *Status, referenceID *string) ([]*Invoice, error)
}
