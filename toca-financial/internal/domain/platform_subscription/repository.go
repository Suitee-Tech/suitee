package platform_subscription

import "context"

type Repository interface {
	Create(ctx context.Context, s *PlatformSubscription) error
	Update(ctx context.Context, s *PlatformSubscription) error
	// GetByTenantID returns the tenant's most recent subscription, or nil.
	GetByTenantID(ctx context.Context, tenantID string) (*PlatformSubscription, error)
	// ListAll returns every subscription across tenants. Used by the status
	// sync, so it bypasses tenant scoping.
	ListAll(ctx context.Context) ([]*PlatformSubscription, error)
}
