package repositories

import (
	"context"
	"encoding/json"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/database"
)

type webhookPostgresRepository struct {
	db *database.PostgresDB
}

func NewWebhookPostgresRepository(db *database.PostgresDB) settings.WebhookRepository {
	return &webhookPostgresRepository{db: db}
}

func (r *webhookPostgresRepository) Create(ctx context.Context, w *settings.WebhookEndpoint) error {
	metadata, _ := json.Marshal(w)
	query := `INSERT INTO core.webhooks (tenant_id, metadata) VALUES ($1, $2) RETURNING id`
	// Assuming ID is generated via PostgreSQL UUID
	err := r.db.QueryRowContext(ctx, query, w.TenantID, string(metadata)).Scan(&w.ID)
	return err
}

func (r *webhookPostgresRepository) GetByID(ctx context.Context, id string) (*settings.WebhookEndpoint, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.webhooks WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var w settings.WebhookEndpoint
	_ = json.Unmarshal(metadata, &w)
	return &w, nil
}

func (r *webhookPostgresRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.WebhookEndpoint, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id::text, metadata
		FROM core.webhooks
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]settings.WebhookEndpoint, 0)
	for rows.Next() {
		var id string
		var metadata []byte
		if err := rows.Scan(&id, &metadata); err != nil {
			return nil, err
		}
		var w settings.WebhookEndpoint
		if err := json.Unmarshal(metadata, &w); err != nil {
			return nil, err
		}
		if w.ID == "" {
			w.ID = id
		}
		out = append(out, w)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *webhookPostgresRepository) Update(ctx context.Context, w *settings.WebhookEndpoint) error {
	metadata, _ := json.Marshal(w)
	_, err := r.db.ExecContext(ctx, "UPDATE core.webhooks SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), w.ID, w.TenantID)
	return err
}

func (r *webhookPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE core.webhooks SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
	return err
}
