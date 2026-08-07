package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type rentalChargeConfigPostgresRepository struct {
	db *database.PostgresDB
}

func NewRentalChargeConfigPostgresRepository(db *database.PostgresDB) rental_charge_config.Repository {
	return &rentalChargeConfigPostgresRepository{db: db}
}

func (r *rentalChargeConfigPostgresRepository) Create(ctx context.Context, config *rental_charge_config.RentalChargeConfig) error {
	config.CreatedAt = time.Now()
	metadata, _ := json.Marshal(config)
	query := `INSERT INTO financial.rental_charge_configs (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, config.ID, config.TenantID, string(metadata)).Scan(&config.CreatedAt)
}

func (r *rentalChargeConfigPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*rental_charge_config.RentalChargeConfig, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.rental_charge_configs WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("rental_charge_config lookup by id: %w", err)
	}
	var c rental_charge_config.RentalChargeConfig
	_ = json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *rentalChargeConfigPostgresRepository) GetByContractID(ctx context.Context, tenantID, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM financial.rental_charge_configs
		WHERE tenant_id = $1 AND deleted_at IS NULL AND (metadata->>'ContractID') = $2
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantID, contractID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("rental_charge_config lookup by contract_id: %w", err)
	}
	var c rental_charge_config.RentalChargeConfig
	if err := json.Unmarshal(metadata, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *rentalChargeConfigPostgresRepository) Update(ctx context.Context, config *rental_charge_config.RentalChargeConfig) error {
	config.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(config)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.rental_charge_configs SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), config.ID, config.TenantID)
	return err
}

func (r *rentalChargeConfigPostgresRepository) Delete(ctx context.Context, tenantID, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.rental_charge_configs SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	return err
}
