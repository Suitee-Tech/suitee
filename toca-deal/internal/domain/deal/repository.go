package deal

import "context"

type Repository interface {
	Create(ctx context.Context, deal *Deal) error
	GetByID(ctx context.Context, tenantID, id string) (*Deal, error)
	Update(ctx context.Context, deal *Deal) error
	Delete(ctx context.Context, tenantID, id string) error
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*Deal, int64, error)
}
