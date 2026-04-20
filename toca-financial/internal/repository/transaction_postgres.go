package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	"github.com/oginoino/toca/pkg/database"
)

type transactionPostgresRepository struct {
	db *database.PostgresDB
}

func NewTransactionPostgresRepository(db *database.PostgresDB) transaction.RepositoryInterface {
	return &transactionPostgresRepository{db: db}
}

func (r *transactionPostgresRepository) Create(ctx context.Context, t *transaction.Transaction) error {
	t.CreatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	query := `INSERT INTO financial.transactions (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, t.ID, t.TenantID, metadata).Scan(&t.CreatedAt)
}

func (r *transactionPostgresRepository) GetByID(ctx context.Context, id string) (*transaction.Transaction, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.transactions WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("transaction not found: %w", err)
	}
	var t transaction.Transaction
	json.Unmarshal(metadata, &t)
	return &t, nil
}

func (r *transactionPostgresRepository) Update(ctx context.Context, t *transaction.Transaction) error {
	t.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.transactions SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, t.ID, t.TenantID)
	return err
}

func (r *transactionPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM financial.transactions WHERE id = $1 AND tenant_id = $2", id, tenantID)
	return err
}

func (r *transactionPostgresRepository) List(ctx context.Context, tenantID string, contractID string, limit, offset int64) ([]*transaction.Transaction, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}
