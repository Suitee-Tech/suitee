package repository

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/database"
)

type apiKeyPostgresRepository struct {
	db *database.PostgresDB
}

func NewAPIKeyPostgresRepository(db *database.PostgresDB) settings.APIKeyRepository {
	return &apiKeyPostgresRepository{db: db}
}

func (r *apiKeyPostgresRepository) Create(ctx context.Context, key *settings.APIKey) error {
	metadata, _ := json.Marshal(key)
	query := `INSERT INTO core.api_keys (tenant_id, metadata) VALUES ($1, $2) RETURNING id`
	err := r.db.QueryRowContext(ctx, query, key.TenantID, metadata).Scan(&key.ID)
	return err
}

func (r *apiKeyPostgresRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.APIKey, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *apiKeyPostgresRepository) Revoke(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE core.api_keys SET metadata = jsonb_set(metadata, '{is_active}', 'false'::jsonb) WHERE id = $1", id)
	return err
}
