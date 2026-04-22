package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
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
	return r.db.QueryRowContext(ctx, query, i.ID, i.TenantID, string(metadata)).Scan(&i.CreatedAt)
}

func (r *invoicePostgresRepository) GetByID(ctx context.Context, id string) (*invoice.Invoice, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.invoices WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("invoice not found: %w", err)
	}
	var i invoice.Invoice
	json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *invoicePostgresRepository) GetByReferenceID(ctx context.Context, referenceID string) ([]*invoice.Invoice, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.invoices
		WHERE deleted_at IS NULL AND (metadata->>'reference_id') = $1
		ORDER BY created_at DESC
	`, referenceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*invoice.Invoice, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var inv invoice.Invoice
		if err := json.Unmarshal(metadata, &inv); err != nil {
			return nil, err
		}
		out = append(out, &inv)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *invoicePostgresRepository) Update(ctx context.Context, i *invoice.Invoice) error {
	i.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(i)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.invoices SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), i.ID, i.TenantID)
	return err
}

func (r *invoicePostgresRepository) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if status != nil && *status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, string(*status))
		argN++
	}
	if referenceID != nil && *referenceID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'reference_id') = $%d", argN))
		args = append(args, *referenceID)
		argN++
	}

	query := "SELECT metadata FROM financial.invoices WHERE " + strings.Join(where, " AND ") + " ORDER BY created_at DESC"
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*invoice.Invoice, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var inv invoice.Invoice
		if err := json.Unmarshal(metadata, &inv); err != nil {
			return nil, err
		}
		out = append(out, &inv)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
