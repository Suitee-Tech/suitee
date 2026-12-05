package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/database"
)

type permissionsPostgresRepository struct {
	db *database.PostgresDB
}

func NewPermissionsPostgresRepository(db *database.PostgresDB) settings.PermissionsRepository {
	return &permissionsPostgresRepository{db: db}
}

func (r *permissionsPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.RolePermissions, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.role_permissions WHERE tenant_id = $1", tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	var s settings.RolePermissions
	if err := json.Unmarshal(metadata, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

func (r *permissionsPostgresRepository) Upsert(ctx context.Context, s *settings.RolePermissions) error {
	metadata, err := json.Marshal(s)
	if err != nil {
		return err
	}
	query := `
		INSERT INTO core.role_permissions (tenant_id, metadata) 
		VALUES ($1, $2)
		ON CONFLICT (tenant_id) DO UPDATE SET metadata = EXCLUDED.metadata
	`
	_, err = r.db.ExecContext(ctx, query, s.TenantID, string(metadata))
	return err
}
