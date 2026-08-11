package invoice

import (
	"context"
	"time"
)

type SearchFilter struct {
	CustomerID   string
	CustomerName string
	Status       string
	MinAmount    *float64
	MaxAmount    *float64
	IssuedFrom   *time.Time
	IssuedTo     *time.Time
	Limit        int64
	Offset       int64
	ReferenceID  string
}

type Repository interface {
	Create(ctx context.Context, invoice *Invoice) error
	GetByID(ctx context.Context, tenantID, id string) (*Invoice, error)
	GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*Invoice, error)
	GetByReferenceID(ctx context.Context, tenantID, referenceID string) ([]*Invoice, error)
	Update(ctx context.Context, invoice *Invoice) error
	List(ctx context.Context, tenantID string, status *Status, referenceID *string) ([]*Invoice, error)
	Search(ctx context.Context, tenantID string, filter SearchFilter) ([]*Invoice, int64, error)
}
