package withdrawal

import "context"

type Repository interface {
	Create(ctx context.Context, w *Withdrawal) error
	GetByID(ctx context.Context, tenantID, id string) (*Withdrawal, error)
	Update(ctx context.Context, w *Withdrawal) error
	List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*Withdrawal, int64, error)
	// GetByExternalID resolves a withdrawal across tenants from the external id
	// echoed back by an Abacate Pay payout webhook (webhooks carry no tenant).
	GetByExternalID(ctx context.Context, externalID string) (*Withdrawal, error)
}
