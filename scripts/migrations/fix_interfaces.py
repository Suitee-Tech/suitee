import os
import re

filepath = 'toca-crm/internal/domain/lead/repository.go'

with open(filepath, 'w') as f:
    f.write("""package lead

import (
"context"
"time"
)

type Repository interface {
Create(ctx context.Context, l *Lead) error
GetByID(ctx context.Context, id string) (*Lead, error)
Update(ctx context.Context, l *Lead) error
AssignBrokerIfUnassigned(ctx context.Context, leadID, tenantID, brokerID, details string) (bool, error)
Delete(ctx context.Context, id string) error
List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool) ([]*Lead, int64, error)
ListUnassigned(ctx context.Context, tenantID string, limit int64) ([]*Lead, error)
GetStats(ctx context.Context, tenantID string) (int64, map[string]int64, float64, error)
GetActiveLeadCountsByBroker(ctx context.Context, tenantID string, brokerIDs []string) (map[string]int, error)
ListForSLARedirect(ctx context.Context, tenantID string, statuses []string, tierID string, maxRetries int, cutoff time.Time, limit int64) ([]*Lead, error)
ReassignBrokerIfCurrent(ctx context.Context, leadID, tenantID, expectedBrokerID, newBrokerID, tierID, details string) (bool, error)
}

type RouletteRepository interface {
GetConfig(ctx context.Context, tenantID string) (*RouletteConfig, error)
UpdateConfig(ctx context.Context, cfg *RouletteConfig) error
SetIndexCAS(ctx context.Context, tenantID, stage string, expected, newIdx int) (bool, error)
NextBroker(ctx context.Context, tenantID, stage string) (string, error)
ListEnabledTenantIDs(ctx context.Context) ([]string, error)
}

type RouletteHistoryRepository interface {
Create(ctx context.Context, h *RouletteHistory) error
}
""")

filepath_broker = 'toca-crm/internal/domain/broker/repository.go'

with open(filepath_broker, 'w') as f:
    f.write("""package broker

import (
"context"
)

type Repository interface {
GetByIDs(ctx context.Context, tenantID string, ids []string) (map[string]*Broker, error)
GetByID(ctx context.Context, id string) (*Broker, error)
}
""")

print("Interfaces created.")
