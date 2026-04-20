package sync

import "context"

type Repository interface {
	Create(ctx context.Context, s *PortalSync) error
	Update(ctx context.Context, s *PortalSync) error
	GetLatestByIntegrationID(ctx context.Context, integrationID string) (*PortalSync, error)
	ListByIntegrationID(ctx context.Context, integrationID string, limit, offset int64) ([]*PortalSync, int64, error)
}
