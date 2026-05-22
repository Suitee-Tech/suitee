package distribution

import "context"

type DistributionRepository interface {
	Create(ctx context.Context, d *Distribution) error
	GetByID(ctx context.Context, tenantID, id string) (*Distribution, error)
	Update(ctx context.Context, d *Distribution) error
	List(ctx context.Context, tenantID, kind, status string, limit, offset int64) ([]*Distribution, int64, error)
}

type RoyaltyAgreementRepository interface {
	Create(ctx context.Context, a *RoyaltyAgreement) error
	GetByID(ctx context.Context, tenantID, id string) (*RoyaltyAgreement, error)
	Update(ctx context.Context, a *RoyaltyAgreement) error
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*RoyaltyAgreement, int64, error)
	// ListDue returns active agreements across all tenants whose next run is
	// due. Used by the distribution scheduler, so it bypasses tenant scoping.
	ListDue(ctx context.Context) ([]*RoyaltyAgreement, error)
}
