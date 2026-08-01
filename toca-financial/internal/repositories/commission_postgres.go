package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

// O arquivo repository.go para commission não foi lido e não parece ter interface explícita clara.
// Vou criar a struct baseada nas conventions do mongodb repository do projeto

type commissionPostgresRepository struct {
	db *database.PostgresDB
}

func NewCommissionPostgresRepository(db *database.PostgresDB) *commissionPostgresRepository {
	return &commissionPostgresRepository{db: db}
}

func (r *commissionPostgresRepository) Create(ctx context.Context, c *commission.Commission) error {
	c.CreatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	if c.SourceEventID != "" {
		query := `INSERT INTO financial.commissions (id, tenant_id, metadata) VALUES ($1, $2, $3)
		          ON CONFLICT (tenant_id, ((metadata->>'source_event_id')))
		          WHERE deleted_at IS NULL AND (metadata->>'source_event_id') IS NOT NULL
		          DO NOTHING
		          RETURNING created_at`
		row := r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, string(metadata))
		if err := row.Scan(&c.CreatedAt); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return commission.ErrCommissionAlreadyExists
			}
			return err
		}
		return nil
	}
	query := `INSERT INTO financial.commissions (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, string(metadata)).Scan(&c.CreatedAt)
}

func (r *commissionPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*commission.Commission, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.commissions WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("commission not found: %w", err)
	}
	var c commission.Commission
	_ = json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *commissionPostgresRepository) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*commission.Commission, error) {
	if tenantID == "" || sourceEventID == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryRowContext(
		ctx,
		"SELECT metadata FROM financial.commissions WHERE tenant_id = $1 AND (metadata->>'source_event_id') = $2 AND deleted_at IS NULL LIMIT 1",
		tenantID,
		sourceEventID,
	).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("commission lookup by source_event_id failed: %w", err)
	}
	var c commission.Commission
	_ = json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *commissionPostgresRepository) Update(ctx context.Context, c *commission.Commission) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.commissions SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), c.ID, c.TenantID)
	return err
}

func (r *commissionPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	var total int64
	if err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1)
		FROM financial.commissions
		WHERE tenant_id = $1 AND deleted_at IS NULL
	`, tenantID).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.commissions
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3
	`, tenantID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*commission.Commission, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c commission.Commission
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, 0, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *commissionPostgresRepository) UpdateStatus(ctx context.Context, tenantID, id string, status commission.Status) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.commissions SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE id = $2 AND tenant_id = $3", status, id, tenantID)
	return err
}

func (r *commissionPostgresRepository) UpdateStatusByDealID(ctx context.Context, tenantID, dealID string, status commission.Status) error {
	_, err := r.db.ExecContext(ctx, "UPDATE financial.commissions SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE metadata->>'deal_id' = $2 AND tenant_id = $3", status, dealID, tenantID)
	return err
}

// ListByDealID devolve todas as commissions (independente do status, exceto
// soft-deletadas) atadas ao deal. Usado por (a) GET /commissions/by-deal/:id
// e (b) o royalty net-base lookup em event_handler.royaltyBaseAmount.
func (r *commissionPostgresRepository) ListByDealID(ctx context.Context, tenantID, dealID string) ([]*commission.Commission, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.commissions
		WHERE tenant_id = $1
		  AND metadata->>'deal_id' = $2
		  AND deleted_at IS NULL
		ORDER BY created_at ASC
	`, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*commission.Commission, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c commission.Commission
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	return out, rows.Err()
}

// ListByBrokerID alimenta a aba "Minhas comissões" do portal do corretor +
// a tela admin /comissoes filtrada por broker. Paginação fica a cargo do
// service quando necessária — broker individual raramente passa de 100.
func (r *commissionPostgresRepository) ListByBrokerID(ctx context.Context, tenantID, brokerID string, limit, offset int64) ([]*commission.Commission, int64, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	var total int64
	if err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1)
		FROM financial.commissions
		WHERE tenant_id = $1 AND metadata->>'broker_id' = $2 AND deleted_at IS NULL
	`, tenantID, brokerID).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.commissions
		WHERE tenant_id = $1 AND metadata->>'broker_id' = $2 AND deleted_at IS NULL
		ORDER BY created_at DESC
		LIMIT $3 OFFSET $4
	`, tenantID, brokerID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]*commission.Commission, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c commission.Commission
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, 0, err
		}
		out = append(out, &c)
	}
	return out, total, rows.Err()
}

func (r *commissionPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.commissions SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
		id, tenantID)
	return err
}
