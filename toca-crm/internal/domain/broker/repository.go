package broker

import (
"context"
)

type Repository interface {
GetByIDs(ctx context.Context, tenantID string, ids []string) (map[string]*Broker, error)
GetByID(ctx context.Context, id string) (*Broker, error)
}
