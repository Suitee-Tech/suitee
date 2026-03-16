package inspection

import "context"

type Repository interface {
	Create(ctx context.Context, insp *Inspection) error
	GetByID(ctx context.Context, id string) (*Inspection, error)
	Update(ctx context.Context, insp *Inspection) error
	Delete(ctx context.Context, id string) error
	List(ctx context.Context, tenantID string, propertyID string, status string, limit, offset int64) ([]*Inspection, int64, error)
}
