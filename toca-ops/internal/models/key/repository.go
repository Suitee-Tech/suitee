package key

import "context"

type Repository interface {
	Create(ctx context.Context, k *Key) error
	GetByID(ctx context.Context, id string) (*Key, error)
	Update(ctx context.Context, k *Key) error
	Delete(ctx context.Context, id string) error
	List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*Key, int64, error)
}
