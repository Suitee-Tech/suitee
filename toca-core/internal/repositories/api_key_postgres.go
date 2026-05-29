package repositories

import (
	"context"
	"encoding/json"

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
	rows, err := r.db.QueryContext(ctx, `
		SELECT id::text, metadata
		FROM core.api_keys
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]settings.APIKey, 0)
	for rows.Next() {
		var id string
		var metadata []byte
		if err := rows.Scan(&id, &metadata); err != nil {
			return nil, err
		}
		var k settings.APIKey
		if err := json.Unmarshal(metadata, &k); err != nil {
			return nil, err
		}
		if k.ID == "" {
			k.ID = id
		}
		out = append(out, k)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *apiKeyPostgresRepository) Revoke(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE core.api_keys SET metadata = jsonb_set(metadata, '{is_active}', 'false'::jsonb) WHERE id = $1", id)
	return err
}
