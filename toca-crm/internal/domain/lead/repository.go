package lead

import (
	"context"
	"time"
)

type Repository interface {
	Create(ctx context.Context, l *Lead) error
	GetByID(ctx context.Context, id string) (*Lead, error)
	ListByAccountID(ctx context.Context, tenantID, accountID string, limit int64) ([]*Lead, error)
	Update(ctx context.Context, l *Lead) error
	Patch(ctx context.Context, leadID, tenantID string, expectedUpdatedAt *time.Time, updates map[string]interface{}) (*Lead, bool, error)
	AssignBrokerIfUnassigned(ctx context.Context, leadID, tenantID, brokerID, details string) (bool, error)
	Delete(ctx context.Context, id string) error
	List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool, brokerID string) ([]*Lead, int64, error)
	ListUnassigned(ctx context.Context, tenantID string, limit int64) ([]*Lead, error)
	CountUnassigned(ctx context.Context, tenantID string) (int64, error)
	GetStats(ctx context.Context, tenantID string, brokerID string) (int64, map[string]int64, float64, error)
	GetActiveLeadCountsByBroker(ctx context.Context, tenantID string, brokerIDs []string) (map[string]int, error)
	ListForSLARedirect(ctx context.Context, tenantID string, statuses []string, tierID string, maxRetries int, cutoff time.Time, limit int64) ([]*Lead, error)
	ReassignBrokerIfCurrent(ctx context.Context, leadID, tenantID, expectedBrokerID, newBrokerID, tierID, details string) (bool, error)
}

type RouletteRepository interface {
	GetConfig(ctx context.Context, tenantID string) (*RouletteConfig, error)
	UpdateConfig(ctx context.Context, cfg *RouletteConfig) error
	SetIndexCAS(ctx context.Context, tenantID, stage string, expected, newIdx int) (bool, error)
	ListEnabledTenantIDs(ctx context.Context) ([]string, error)
}

type RouletteHistoryRepository interface {
	Create(ctx context.Context, h *RouletteHistory) error
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*RouletteHistory, int64, error)
}
