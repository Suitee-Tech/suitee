package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/oginoino/toca/pkg/database"
)

const defaultFallbackRole = "corretor"

type tenantSettingsPostgresRepository struct {
	db *database.PostgresDB
}

func NewTenantSettingsPostgresRepository(db *database.PostgresDB) *tenantSettingsPostgresRepository {
	return &tenantSettingsPostgresRepository{db: db}
}

func (r *tenantSettingsPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (map[string]interface{}, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM toca_auth.tenant_settings
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return map[string]interface{}{}, nil
		}
		return map[string]interface{}{}, nil
	}

	var out map[string]interface{}
	if err := json.Unmarshal(metadata, &out); err != nil {
		return nil, err
	}
	if out == nil {
		out = map[string]interface{}{}
	}
	return out, nil
}

func (r *tenantSettingsPostgresRepository) GetDefaultRole(ctx context.Context, tenantID string) (string, error) {
	var role sql.NullString
	err := r.db.QueryRowContext(ctx, `
		SELECT COALESCE(metadata->>'defaultRole', metadata->>'default_role')
		FROM core.role_permissions
		WHERE tenant_id = $1
		LIMIT 1
	`, tenantID).Scan(&role)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return defaultFallbackRole, nil
		}
		return defaultFallbackRole, nil
	}
	if !role.Valid || role.String == "" {
		return defaultFallbackRole, nil
	}
	return role.String, nil
}
