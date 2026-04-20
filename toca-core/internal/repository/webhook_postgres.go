package repository

import (
	"context"
	"encoding/json"
	"fmt"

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
	err := r.db.QueryRowContext(ctx, query, w.TenantID, metadata).Scan(&w.ID)
	return err
}

func (r *webhookPostgresRepository) GetByID(ctx context.Context, id string) (*settings.WebhookEndpoint, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.webhooks WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var w settings.WebhookEndpoint
	json.Unmarshal(metadata, &w)
	return &w, nil
}

func (r *webhookPostgresRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.WebhookEndpoint, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *webhookPostgresRepository) Update(ctx context.Context, w *settings.WebhookEndpoint) error {
	metadata, _ := json.Marshal(w)
	_, err := r.db.ExecContext(ctx, "UPDATE core.webhooks SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, w.ID, w.TenantID)
	return err
}

func (r *webhookPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM core.webhooks WHERE id = $1", id)
	return err
}
