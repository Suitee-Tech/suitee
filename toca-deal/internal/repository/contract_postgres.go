package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
)

type contractPostgresRepository struct {
	db *database.PostgresDB
}

func NewContractPostgresRepository(db *database.PostgresDB) contract.Repository {
	return &contractPostgresRepository{db: db}
}

func (r *contractPostgresRepository) Create(ctx context.Context, c *contract.Contract) error {
	if c.ID == "" {
		c.ID = uuid.NewString()
	}
	c.CreatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	query := `INSERT INTO deal.contracts (id, tenant_id, deal_id, metadata) VALUES ($1, $2, $3, $4) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, c.DealID, metadata).Scan(&c.CreatedAt)
}

func (r *contractPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.contracts WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("contract not found: %w", err)
	}
	var c contract.Contract
	json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *contractPostgresRepository) GetByDealID(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *contractPostgresRepository) Update(ctx context.Context, c *contract.Contract) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	_, err := r.db.ExecContext(ctx, "UPDATE deal.contracts SET metadata = $1 WHERE id = $2", metadata, c.ID)
	return err
}

func (r *contractPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM deal.contracts WHERE id = $1 AND tenant_id = $2", id, tenantID)
	return err
}

func (r *contractPostgresRepository) List(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
