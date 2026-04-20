package repository

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/database"
)

type tenantSettingsPostgresRepository struct {
	db *database.PostgresDB
}

func NewTenantSettingsPostgresRepository(db *database.PostgresDB) *tenantSettingsPostgresRepository {
	return &tenantSettingsPostgresRepository{db: db}
}

func (r *tenantSettingsPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (map[string]interface{}, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *tenantSettingsPostgresRepository) GetDefaultRole(ctx context.Context, tenantID string) (string, error) {
	return "member", nil // Fallback ou mock temporário para compilar sem o MongoDB
}
