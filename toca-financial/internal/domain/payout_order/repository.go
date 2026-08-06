package payout_order

import "context"

// ListFilter narrows a List query without using positional args. All
// fields are optional; empty strings/zero values fall through.
type ListFilter struct {
	Status        string
	SourceType    string
	SourceID      string
	ContractID    string
	RecipientType string
	RecipientID   string
	GroupID       string
	Limit         int64
	Offset        int64
}

type Repository interface {
	Create(ctx context.Context, order *PayoutOrder) error
	GetByID(ctx context.Context, tenantID, id string) (*PayoutOrder, error)
	GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*PayoutOrder, error)
	List(ctx context.Context, tenantID string, filter ListFilter) ([]*PayoutOrder, int64, error)
	Totals(ctx context.Context, tenantID string, filter ListFilter) (*PayoutOrderTotals, error)
	ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*PayoutOrder, error)
	Update(ctx context.Context, order *PayoutOrder) error
	Delete(ctx context.Context, tenantID, id string) error
}
