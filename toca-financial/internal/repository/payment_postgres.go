package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain"
)

type paymentPostgresRepository struct {
	db *database.PostgresDB
}

func NewPaymentPostgresRepository(db *database.PostgresDB) *paymentPostgresRepository {
	return &paymentPostgresRepository{db: db}
}

func (r *paymentPostgresRepository) Create(ctx context.Context, p *domain.Payment) error {
	p.CreatedAt = time.Now()
	metadata, _ := json.Marshal(p)
	// Como p.ID usa bson.ObjectID, o ID pode precisar ser gerado fora ou deixado pro banco
	query := `INSERT INTO financial.payments (tenant_id, metadata) VALUES ($1, $2) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, p.TenantID, string(metadata)).Scan(&p.CreatedAt)
}

func (r *paymentPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*domain.Payment, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.payments WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("payment not found: %w", err)
	}
	var p domain.Payment
	_ = json.Unmarshal(metadata, &p)
	return &p, nil
}
func (r *paymentPostgresRepository) FindByTransactionID(ctx context.Context, txID string) (*domain.Payment, error) {
	var metadata []byte
	// Usando query baseada em JSON para piloto ou assumindo q TransactionID eh indexado
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.payments WHERE metadata->>'transaction_id' = $1", txID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("payment not found: %w", err)
	}
	var p domain.Payment
	_ = json.Unmarshal(metadata, &p)
	return &p, nil
}

func (r *paymentPostgresRepository) Update(ctx context.Context, p *domain.Payment) error {
	p.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(p)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.payments SET metadata = $1 WHERE metadata->>'transaction_id' = $2", string(metadata), p.TransactionID)
	return err
}

func (r *paymentPostgresRepository) UpdateStatus(ctx context.Context, id, tenantID string, status domain.PaymentStatus) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.payments SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE id = $2 AND tenant_id = $3", status, id, tenantID)
	return err
}

func (r *paymentPostgresRepository) GetByTransactionID(ctx context.Context, tenantID, txID string) (*domain.Payment, error) {
	return r.FindByTransactionID(ctx, txID)
}
