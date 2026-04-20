package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
	"github.com/oginoino/toca/pkg/database"
)

type invoicePostgresRepository struct {
	db *database.PostgresDB
}

func NewInvoicePostgresRepository(db *database.PostgresDB) invoice.Repository {
	return &invoicePostgresRepository{db: db}
}

func (r *invoicePostgresRepository) Create(ctx context.Context, i *invoice.Invoice) error {
	i.CreatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	query := `INSERT INTO financial.invoices (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, i.ID, i.TenantID, metadata).Scan(&i.CreatedAt)
}

func (r *invoicePostgresRepository) GetByID(ctx context.Context, id string) (*invoice.Invoice, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.invoices WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("invoice not found: %w", err)
	}
	var i invoice.Invoice
	json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *invoicePostgresRepository) GetByReferenceID(ctx context.Context, referenceID string) ([]*invoice.Invoice, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *invoicePostgresRepository) Update(ctx context.Context, i *invoice.Invoice) error {
	i.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.invoices SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, i.ID, i.TenantID)
	return err
}

func (r *invoicePostgresRepository) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
