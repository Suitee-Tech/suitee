package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/platform_subscription"
)

type platformSubscriptionPostgresRepository struct {
	db *database.PostgresDB
}

func NewPlatformSubscriptionPostgresRepository(db *database.PostgresDB) platform_subscription.Repository {
	return &platformSubscriptionPostgresRepository{db: db}
}

func (r *platformSubscriptionPostgresRepository) Create(ctx context.Context, s *platform_subscription.PlatformSubscription) error {
	s.CreatedAt = time.Now()
	metadata, _ := json.Marshal(s)
	query := `INSERT INTO financial.platform_subscriptions (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, s.ID, s.TenantID, string(metadata)).Scan(&s.CreatedAt)
}

func (r *platformSubscriptionPostgresRepository) Update(ctx context.Context, s *platform_subscription.PlatformSubscription) error {
	s.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(s)
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.platform_subscriptions SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3",
		string(metadata), s.ID, s.TenantID)
	return err
}

func (r *platformSubscriptionPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (*platform_subscription.PlatformSubscription, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata FROM financial.platform_subscriptions
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC LIMIT 1`, tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("platform subscription lookup failed: %w", err)
	}
	var s platform_subscription.PlatformSubscription
	if err := json.Unmarshal(metadata, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

func (r *platformSubscriptionPostgresRepository) ListAll(ctx context.Context) ([]*platform_subscription.PlatformSubscription, error) {
	rows, err := r.db.QueryServiceRows(ctx,
		`SELECT metadata FROM financial.platform_subscriptions WHERE deleted_at IS NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*platform_subscription.PlatformSubscription, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var s platform_subscription.PlatformSubscription
		if err := json.Unmarshal(metadata, &s); err != nil {
			return nil, err
		}
		out = append(out, &s)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
