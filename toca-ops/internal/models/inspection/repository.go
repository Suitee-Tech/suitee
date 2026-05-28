package inspection

import "context"

type ListFilter struct {
	TenantID   string
	PropertyID string
	ContractID string
	Status     string
	Type       string
	Limit      int64
	Offset     int64
}

type Repository interface {
	Create(ctx context.Context, insp *Inspection) error
	GetByID(ctx context.Context, id string) (*Inspection, error)
	Update(ctx context.Context, insp *Inspection) error
	Delete(ctx context.Context, id string) error
	List(ctx context.Context, f ListFilter) ([]*Inspection, int64, error)
}
