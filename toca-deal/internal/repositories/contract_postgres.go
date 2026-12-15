package repositories

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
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
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, c.DealID, string(metadata)).Scan(&c.CreatedAt)
}

func (r *contractPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.contracts WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("contract not found: %w", err)
	}
	var c contract.Contract
	if err := json.Unmarshal(metadata, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *contractPostgresRepository) GetByDealID(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return r.queryByDealID(ctx, tenantID, dealID, false)
}

// GetByDealIDService resolves deal contracts on the service pool for portal
// signature lookups once signer ownership of the deal has been verified.
func (r *contractPostgresRepository) GetByDealIDService(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	return r.queryByDealID(ctx, tenantID, dealID, true)
}

func (r *contractPostgresRepository) queryByDealID(ctx context.Context, tenantID, dealID string, service bool) ([]*contract.Contract, error) {
	const q = `
		SELECT metadata
		FROM deal.contracts
		WHERE tenant_id = $1 AND deleted_at IS NULL AND deal_id = $2
		ORDER BY created_at DESC
		LIMIT 500
	`
	scanContracts := func(next func() bool, scan func(...any) error, errFn func() error) ([]*contract.Contract, error) {
		out := make([]*contract.Contract, 0)
		for next() {
			var metadata []byte
			if err := scan(&metadata); err != nil {
				return nil, err
			}
			var c contract.Contract
			if err := json.Unmarshal(metadata, &c); err != nil {
				return nil, err
			}
			out = append(out, &c)
		}
		if err := errFn(); err != nil {
			return nil, err
		}
		return out, nil
	}

	if service {
		rows, err := r.db.QueryServiceRows(ctx, q, tenantID, dealID)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return scanContracts(rows.Next, rows.Scan, rows.Err)
	}

	rows, err := r.db.QueryContext(ctx, q, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanContracts(rows.Next, rows.Scan, rows.Err)
}

func (r *contractPostgresRepository) Update(ctx context.Context, c *contract.Contract) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	// B12: predicado de tenant como defesa em profundidade.
	res, err := r.db.ExecContext(ctx, "UPDATE deal.contracts SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), c.ID, c.TenantID)
	if err != nil {
		return err
	}
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return fmt.Errorf("contract not updated: id=%s tenant=%s not found", c.ID, c.TenantID)
	}
	return nil
}

// Compare the revision timestamp so a regeneration and a send cannot both
// overwrite the same draft. Tenant and soft-delete filters are mandatory.
func (r *contractPostgresRepository) UpdateIfUnchanged(ctx context.Context, c *contract.Contract, expectedUpdatedAt time.Time) error {
	c.UpdatedAt = time.Now()
	metadata, err := json.Marshal(c)
	if err != nil {
		return err
	}
	result, err := r.db.ExecContext(ctx, `UPDATE deal.contracts SET metadata = $1
		WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL
		AND COALESCE(metadata->>'updated_at', '0001-01-01T00:00:00Z') = $4`,
		string(metadata), c.ID, c.TenantID, expectedUpdatedAt.Format(time.RFC3339Nano))
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n != 1 {
		return contract.ErrConcurrentModification
	}
	return err
}

// UpdateIfUnchangedInTx keeps signature transitions and their outbox atomic.
func (r *contractPostgresRepository) UpdateIfUnchangedInTx(ctx context.Context, tx *sqlx.Tx, c *contract.Contract, expected time.Time) error {
	c.UpdatedAt = time.Now()
	metadata, err := json.Marshal(c)
	if err != nil {
		return err
	}
	result, err := tx.ExecContext(ctx, `UPDATE deal.contracts SET metadata=$1
 WHERE id=$2 AND tenant_id=$3 AND deleted_at IS NULL
 AND COALESCE(metadata->>'updated_at', '0001-01-01T00:00:00Z')=$4`, string(metadata), c.ID, c.TenantID, expected.Format(time.RFC3339Nano))
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err == nil && n != 1 {
		return contract.ErrConcurrentModification
	}
	return err
}

// UpdateInTx mirrors Update but executes against the caller-supplied
// transaction, so the contract row update can be batched with an
// EnqueueOutboxInTx call in the same RunInTx callback (audit P0.1).
func (r *contractPostgresRepository) UpdateInTx(ctx context.Context, tx *sqlx.Tx, c *contract.Contract) error {
	if tx == nil {
		return fmt.Errorf("transaction is nil; use Update for non-tx callers")
	}
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	res, err := tx.ExecContext(ctx, "UPDATE deal.contracts SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL", string(metadata), c.ID, c.TenantID)
	if err != nil {
		return err
	}
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return fmt.Errorf("contract not updated in tx: id=%s tenant=%s not found", c.ID, c.TenantID)
	}
	return nil
}

func (r *contractPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE deal.contracts SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	return err
}

// ListByPropertyID returns every non-deleted contract whose metadata
// references the given PropertyID. Uses the service pool so the sweep
// covers all tenants in one query — the property.updated subscriber needs
// to find contracts wherever they live since the event originates from
// toca-core, which has no per-tenant scoping at this stage.
func (r *contractPostgresRepository) ListByPropertyID(ctx context.Context, propertyID string) ([]*contract.Contract, error) {
	rows, err := r.db.QueryServiceRows(ctx, `
		SELECT metadata
		FROM deal.contracts
		WHERE deleted_at IS NULL
		  AND (metadata->>'property_id') = $1
		ORDER BY created_at DESC
		LIMIT 500
	`, propertyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*contract.Contract, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c contract.Contract
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// ListAutoAdjustDue returns every active contract with auto_adjust=true and
// next_adjustment <= today. Cross-tenant by design — the auto-readjustment
// scheduler runs in main.go without a tenant context. Uses the service pool
// (BYPASSRLS) for the same reason as ListByPropertyID.
func (r *contractPostgresRepository) ListAutoAdjustDue(ctx context.Context, today time.Time) ([]*contract.Contract, error) {
	dateStr := today.Format("2006-01-02")
	rows, err := r.db.QueryServiceRows(ctx, `
		SELECT metadata
		FROM deal.contracts
		WHERE deleted_at IS NULL
		  AND (metadata->>'auto_adjust')::boolean = true
		  AND (metadata->>'next_adjustment') IS NOT NULL
		  AND (metadata->>'next_adjustment') <> ''
		  AND (metadata->>'next_adjustment') <= $1
		  AND (metadata->>'status') IN ('SIGNED','ACTIVE')
		ORDER BY created_at ASC
		LIMIT 500
	`, dateStr)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*contract.Contract, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c contract.Contract
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// ListMissingCRMSnapshot returns every non-deleted contract whose denormalized
// CRM snapshot is missing at least one of client/property_id/customer_id/value.
// Runs on the service pool so the backfill cmd can sweep every tenant in one
// pass; when tenantID is non-empty, narrows to that tenant only.
func (r *contractPostgresRepository) ListMissingCRMSnapshot(ctx context.Context, tenantID string) ([]*contract.Contract, error) {
	args := []any{}
	query := `
		SELECT metadata
		FROM deal.contracts
		WHERE deleted_at IS NULL
		  AND (
		    COALESCE(metadata->>'client', '') = ''
		    OR COALESCE(metadata->>'property_id', '') = ''
		    OR COALESCE(metadata->>'customer_id', '') = ''
		    OR COALESCE((metadata->>'value')::float, 0) = 0
		  )
	`
	if tenantID != "" {
		query += " AND tenant_id = $1"
		args = append(args, tenantID)
	}
	query += " ORDER BY created_at DESC LIMIT 500"

	rows, err := r.db.QueryServiceRows(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*contract.Contract, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c contract.Contract
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *contractPostgresRepository) List(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	args := []any{tenantID}
	query := `
		SELECT metadata
		FROM deal.contracts
		WHERE tenant_id = $1 AND deleted_at IS NULL
	`
	if status != nil && *status != "" {
		query += " AND (metadata->>'status') = $2"
		args = append(args, string(*status))
	}
	query += " ORDER BY created_at DESC LIMIT 500"

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*contract.Contract, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c contract.Contract
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// ListByPropertyAndTenant returns tenant-scoped non-deleted contracts linked to propertyID.
func (r *contractPostgresRepository) ListByPropertyAndTenant(ctx context.Context, tenantID, propertyID string, status *contract.Status, contractType string) ([]*contract.Contract, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL", "(metadata->>'property_id') = $2"}
	args := []any{tenantID, propertyID}
	argN := 3
	if status != nil && *status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, string(*status))
		argN++
	}
	if contractType != "" {
		where = append(where, fmt.Sprintf("LOWER(COALESCE(metadata->>'type', '')) = LOWER($%d)", argN))
		args = append(args, contractType)
	}
	query := "SELECT metadata FROM deal.contracts WHERE " + strings.Join(where, " AND ") + " ORDER BY created_at DESC LIMIT 500"
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*contract.Contract, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c contract.Contract
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// ListByFilter lista contratos do tenant filtrando opcionalmente por tipo,
// ano de assinatura/início e lista de status, sem o teto de 500 contratos
// genérico que poderia cortar contratos de venda atrás de locações antigas.
func (r *contractPostgresRepository) ListByFilter(ctx context.Context, tenantID, contractType string, year int, statuses []string) ([]*contract.Contract, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if strings.TrimSpace(contractType) != "" {
		where = append(where, fmt.Sprintf("LOWER(COALESCE(metadata->>'type', '')) = LOWER($%d)", argN))
		args = append(args, strings.TrimSpace(contractType))
		argN++
	}
	if len(statuses) > 0 {
		where = append(where, fmt.Sprintf("(metadata->>'status') = ANY($%d)", argN))
		args = append(args, statuses)
		argN++
	}
	if year > 0 {
		where = append(where, fmt.Sprintf(
			"EXTRACT(YEAR FROM (COALESCE(NULLIF(metadata->>'start_date',''), metadata->>'created_at')::timestamptz AT TIME ZONE 'America/Sao_Paulo'))::int = $%d",
			argN,
		))
		args = append(args, year)
		argN++
	}

	query := "SELECT metadata FROM deal.contracts WHERE " + strings.Join(where, " AND ") + " ORDER BY created_at DESC LIMIT 2000"
	scanRows := func(next func() bool, scan func(...any) error, errFn func() error) ([]*contract.Contract, error) {
		out := make([]*contract.Contract, 0)
		for next() {
			var metadata []byte
			if err := scan(&metadata); err != nil {
				return nil, err
			}
			var c contract.Contract
			if err := json.Unmarshal(metadata, &c); err != nil {
				return nil, err
			}
			out = append(out, &c)
		}
		if err := errFn(); err != nil {
			return nil, err
		}
		return out, nil
	}
	if database.TxFromCtx(ctx) != nil {
		rows, err := r.db.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		return scanRows(rows.Next, rows.Scan, rows.Err)
	}
	rows, err := r.db.QueryServiceRows(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanRows(rows.Next, rows.Scan, rows.Err)
}
