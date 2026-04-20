package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/oginoino/toca/pkg/database"
)

type transferPostgresRepository struct {
	db *database.PostgresDB
}

func NewTransferPostgresRepository(db *database.PostgresDB) transfer.RepositoryInterface {
	return &transferPostgresRepository{db: db}
}

func (r *transferPostgresRepository) Create(ctx context.Context, t *transfer.OwnerTransfer) error {
	t.CreatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	query := `INSERT INTO financial.transfers (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, t.ID, t.TenantID, metadata).Scan(&t.CreatedAt)
}

func (r *transferPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.transfers WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("transfer not found: %w", err)
	}
	var t transfer.OwnerTransfer
	json.Unmarshal(metadata, &t)
	return &t, nil
}

func (r *transferPostgresRepository) Update(ctx context.Context, t *transfer.OwnerTransfer) error {
	t.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.transfers SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, t.ID, t.TenantID)
	return err
}

func (r *transferPostgresRepository) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.transfers SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE id = $2 AND tenant_id = $3", status, id, tenantID)
	return err
}

func (r *transferPostgresRepository) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}
