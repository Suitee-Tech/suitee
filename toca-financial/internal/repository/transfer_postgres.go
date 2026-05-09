package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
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
	return r.db.QueryRowContext(ctx, query, t.ID, t.TenantID, string(metadata)).Scan(&t.CreatedAt)
}

func (r *transferPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.transfers WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("transfer not found: %w", err)
	}
	var t transfer.OwnerTransfer
	_ = json.Unmarshal(metadata, &t)
	return &t, nil
}

func (r *transferPostgresRepository) Update(ctx context.Context, t *transfer.OwnerTransfer) error {
	t.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(t)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.transfers SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), t.ID, t.TenantID)
	return err
}

func (r *transferPostgresRepository) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.transfers SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE id = $2 AND tenant_id = $3", status, id, tenantID)
	return err
}

func (r *transferPostgresRepository) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if contractID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'contract_id') = $%d", argN))
		args = append(args, contractID)
		argN++
	}
	if ownerID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'owner_id') = $%d", argN))
		args = append(args, ownerID)
		argN++
	}
	if status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, status)
		argN++
	}
	if referenceMonth != "" {
		where = append(where, fmt.Sprintf("(metadata->>'reference_month') = $%d", argN))
		args = append(args, referenceMonth)
		argN++
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")
	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.transfers "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.transfers %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*transfer.OwnerTransfer, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var t transfer.OwnerTransfer
		if err := json.Unmarshal(metadata, &t); err != nil {
			return nil, 0, err
		}
		out = append(out, &t)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	return out, total, nil
}

func (r *transferPostgresRepository) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	limit := filter.Limit
	if limit <= 0 {
		limit = 10
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if v := strings.TrimSpace(filter.ContractID); v != "" {
		where = append(where, fmt.Sprintf("(metadata->>'contract_id') = $%d", argN))
		args = append(args, v)
		argN++
	}
	owner := strings.TrimSpace(filter.OwnerID)
	if owner == "" {
		owner = strings.TrimSpace(filter.BrokerID)
	}
	if owner != "" {
		where = append(where, fmt.Sprintf("(metadata->>'owner_id') = $%d", argN))
		args = append(args, owner)
		argN++
	}
	if v := strings.TrimSpace(filter.Status); v != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, v)
		argN++
	}
	if v := strings.TrimSpace(filter.ReferenceMonth); v != "" {
		where = append(where, fmt.Sprintf("(metadata->>'reference_month') = $%d", argN))
		args = append(args, v)
		argN++
	}

	if filter.MinAmount != nil {
		where = append(where, fmt.Sprintf("COALESCE((metadata->>'net_amount')::numeric, 0) >= $%d", argN))
		args = append(args, *filter.MinAmount)
		argN++
	}
	if filter.MaxAmount != nil {
		where = append(where, fmt.Sprintf("COALESCE((metadata->>'net_amount')::numeric, 0) <= $%d", argN))
		args = append(args, *filter.MaxAmount)
		argN++
	}

	if filter.DateFrom != nil {
		where = append(where, fmt.Sprintf("created_at >= $%d", argN))
		args = append(args, *filter.DateFrom)
		argN++
	}
	if filter.DateTo != nil {
		where = append(where, fmt.Sprintf("created_at <= $%d", argN))
		args = append(args, *filter.DateTo)
		argN++
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")
	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.transfers "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.transfers %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*transfer.OwnerTransfer, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var t transfer.OwnerTransfer
		if err := json.Unmarshal(metadata, &t); err != nil {
			return nil, 0, err
		}
		out = append(out, &t)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}
