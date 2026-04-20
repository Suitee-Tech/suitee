package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/collection"
	"github.com/oginoino/toca/pkg/database"
)

type collectionPostgresRepository struct {
	db *database.PostgresDB
}

func NewCollectionPostgresRepository(db *database.PostgresDB) collection.RepositoryInterface {
	return &collectionPostgresRepository{db: db}
}

func (r *collectionPostgresRepository) Create(ctx context.Context, c *collection.Collection) error {
	c.CreatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	query := `INSERT INTO financial.collections (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, metadata).Scan(&c.CreatedAt)
}

func (r *collectionPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*collection.Collection, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.collections WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("collection not found: %w", err)
	}
	var c collection.Collection
	json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *collectionPostgresRepository) Update(ctx context.Context, c *collection.Collection) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.collections SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, c.ID, c.TenantID)
	return err
}

func (r *collectionPostgresRepository) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*collection.Collection, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *collectionPostgresRepository) AddAction(ctx context.Context, tenantID, id string, action collection.Action) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *collectionPostgresRepository) FindByChargeID(ctx context.Context, tenantID, chargeID string) (*collection.Collection, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *collectionPostgresRepository) FindByContract(ctx context.Context, contractID, tenantID string) ([]*collection.Collection, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *collectionPostgresRepository) FindActiveByDebtor(ctx context.Context, debtorID, tenantID string) (*collection.Collection, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *collectionPostgresRepository) GetStats(ctx context.Context, tenantID string) (*collection.CollectionStats, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
