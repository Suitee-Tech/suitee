package lead

import (
	"context"
	"time"
)

type RouletteAuditEntry struct {
	ID         string                 `json:"id"`
	TenantID   string                 `json:"tenant_id"`
	ActorID    string                 `json:"actor_id"`
	ActorEmail string                 `json:"actor_email,omitempty"`
	Action     string                 `json:"action"`
	TargetID   string                 `json:"target_id,omitempty"`
	Diff       map[string]interface{} `json:"diff"`
	CreatedAt  time.Time              `json:"created_at"`
}

type RouletteAuditRepository interface {
	Create(ctx context.Context, entry *RouletteAuditEntry) error
	List(ctx context.Context, tenantID string, limit, offset int64, action string) ([]*RouletteAuditEntry, int64, error)
}

