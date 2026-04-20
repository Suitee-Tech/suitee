package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/pkg/database"
)

type roulettePostgresRepository struct {
	db *database.PostgresDB
}

func NewRoulettePostgresRepository(db *database.PostgresDB) *roulettePostgresRepository {
	return &roulettePostgresRepository{db: db}
}

func (r *roulettePostgresRepository) GetConfig(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM crm.roulette_configs WHERE tenant_id = $1", tenantID).Scan(&metadata)
	if err != nil {
		// Fallback defaults
		return &lead.RouletteConfig{
			TenantID:      tenantID,
			Enabled:       false,
			ActiveBrokers: []string{},
			LastIndex:     -1,
			UpdatedAt:     time.Now(),
		}, nil
	}
	var config lead.RouletteConfig
	json.Unmarshal(metadata, &config)
	return &config, nil
}

func (r *roulettePostgresRepository) UpdateConfig(ctx context.Context, config *lead.RouletteConfig) error {
	config.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(config)
	query := `
		INSERT INTO crm.roulette_configs (tenant_id, metadata) 
		VALUES ($1, $2)
		ON CONFLICT (tenant_id) DO UPDATE SET metadata = EXCLUDED.metadata
	`
	_, err := r.db.ExecContext(ctx, query, config.TenantID, metadata)
	return err
}

func (r *roulettePostgresRepository) NextBroker(ctx context.Context, tenantID string, stage string) (string, error) {
	// Dummy pilot implementation for compilation
	return "", nil
}

func (r *roulettePostgresRepository) SetIndexCAS(ctx context.Context, tenantID string, stage string, expected int, next int) (bool, error) {
	return false, fmt.Errorf("not implemented in postgres pilot")
}

func (r *roulettePostgresRepository) ListEnabledTenantIDs(ctx context.Context) ([]string, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
