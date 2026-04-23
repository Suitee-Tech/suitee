package integration

import (
	"context"
	"time"
)

type Repository interface {
	Create(ctx context.Context, integ *PortalIntegration) error
	GetByID(ctx context.Context, id string) (*PortalIntegration, error)
	GetByFeedToken(ctx context.Context, token string) (*PortalIntegration, error)
	GetByTenantAndPortal(ctx context.Context, tenantID string, portal PortalType) (*PortalIntegration, error)
	Update(ctx context.Context, integ *PortalIntegration) error
	Delete(ctx context.Context, id string) error
	ListByTenant(ctx context.Context, tenantID string) ([]*PortalIntegration, error)
	ListActive(ctx context.Context) ([]*PortalIntegration, error)
}

type FeedCacheRepository interface {
	Get(ctx context.Context, integrationID string) (*FeedCache, error)
	Set(ctx context.Context, cache *FeedCache) error
}

type FeedCache struct {
	IntegrationID string
	Content       []byte
	UpdatedAt     time.Time
}
