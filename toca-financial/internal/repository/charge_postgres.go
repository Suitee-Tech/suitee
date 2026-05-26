package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jmoiron/sqlx"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type chargePostgresRepository struct {
	db *database.PostgresDB
}

func NewChargePostgresRepository(db *database.PostgresDB) charge.RepositoryInterface {
	return &chargePostgresRepository{db: db}
}

func (r *chargePostgresRepository) Create(ctx context.Context, c *charge.Charge) error {
	c.CreatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	// When SourceEventID is set, this charge originated from an upstream
	// broker event — use ON CONFLICT DO NOTHING against the partial unique
	// index uq_finance_charges_source_event_id so reentries collapse to a
	// single row. RETURNING is split so we can distinguish "inserted" from
	// "skipped" via the absence of a returned created_at.
	if c.SourceEventID != "" {
		query := `INSERT INTO financial.charges (id, tenant_id, metadata) VALUES ($1, $2, $3)
		          ON CONFLICT ON CONSTRAINT uq_finance_charges_source_event_id DO NOTHING
		          RETURNING created_at`
		row := r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, string(metadata))
		if err := row.Scan(&c.CreatedAt); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return charge.ErrChargeAlreadyExists
			}
			return err
		}
		return nil
	}
	query := `INSERT INTO financial.charges (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, string(metadata)).Scan(&c.CreatedAt)
}

func (r *chargePostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.charges WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("charge not found: %w", err)
	}
	var c charge.Charge
	_ = json.Unmarshal(metadata, &c)
	return &c, nil
}

// GetBySourceEventID resolves the charge previously materialized from a
// cross-service event. Returns (nil, nil) when nothing matches — handlers
// use that to decide whether to create or to reconcile against existing.
func (r *chargePostgresRepository) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*charge.Charge, error) {
	if sourceEventID == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryRowContext(
		ctx,
		"SELECT metadata FROM financial.charges WHERE tenant_id = $1 AND (metadata->>'source_event_id') = $2 AND deleted_at IS NULL LIMIT 1",
		tenantID, sourceEventID,
	).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("charge lookup by source_event_id failed: %w", err)
	}
	var c charge.Charge
	if err := json.Unmarshal(metadata, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

// GetByAbacateCheckoutID resolves the charge whose Abacate Pay checkout — the
// current one or a superseded (reissued) one — matches checkoutID. Used by the
// payment webhook, which carries no tenant context: an Abacate checkout id is
// globally unique. Returns (nil, nil) when nothing matches.
//
// This method is intentionally not on charge.RepositoryInterface; callers reach
// it via an optional interface assertion so existing repository mocks are
// unaffected.
func (r *chargePostgresRepository) GetByAbacateCheckoutID(ctx context.Context, checkoutID string) (*charge.Charge, error) {
	if checkoutID == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata FROM financial.charges
		WHERE deleted_at IS NULL
		  AND ( (metadata->>'abacate_checkout_id') = $1
		        OR (metadata->'prior_checkout_ids') @> to_jsonb($1::text) )
		LIMIT 1`, checkoutID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("charge lookup by abacate_checkout_id failed: %w", err)
	}
	var c charge.Charge
	if err := json.Unmarshal(metadata, &c); err != nil {
		return nil, err
	}
	return &c, nil
}

func (r *chargePostgresRepository) Update(ctx context.Context, c *charge.Charge) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.charges SET metadata = $1 WHERE id = $2 AND tenant_id = $3", string(metadata), c.ID, c.TenantID)
	return err
}

func (r *chargePostgresRepository) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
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
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.charges "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.charges %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	if len(partyIDs) == 0 {
		return []*charge.Charge{}, 0, nil
	}
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL", "(metadata->>'tenant_party_id') = ANY($2)"}
	args := []any{tenantID, partyIDs}
	argN := 3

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
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.charges "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.charges %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c charge.Charge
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

// ListByLeadIDs serve o portal cliente: lista charges em que algum
// leadID da conta do caller aparece tanto na posição customer
// (metadata->>'lead_id') quanto na posição owner (metadata->>'owner_id').
// Permite que:
//   - Inquilino veja charges que precisa pagar (lead_id ∈ leadIDs)
//   - Owner veja charges de imóveis seus (owner_id ∈ leadIDs)
//
// Filtros opcionais (status, referenceMonth) seguem o mesmo padrão dos
// outros listings. ARRAY[]::text[] vazio devolveria zero rows — short-
// circuita antes para evitar round-trip.
func (r *chargePostgresRepository) ListByLeadIDs(ctx context.Context, tenantID string, leadIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	if len(leadIDs) == 0 {
		return []*charge.Charge{}, 0, nil
	}
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	where := []string{
		"tenant_id = $1",
		"deleted_at IS NULL",
		"((metadata->>'lead_id') = ANY($2) OR (metadata->>'owner_id') = ANY($2))",
	}
	args := []any{tenantID, leadIDs}
	argN := 3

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
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.charges "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf(
		"SELECT metadata FROM financial.charges %s ORDER BY (metadata->>'due_date') DESC, created_at DESC LIMIT $%d OFFSET $%d",
		whereSQL, argN, argN+1,
	)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) Search(ctx context.Context, tenantID string, filter charge.SearchFilter) ([]*charge.Charge, int64, error) {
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
	if len(filter.PartyIDs) > 0 {
		where = append(where, fmt.Sprintf("(metadata->>'tenant_party_id') = ANY($%d)", argN))
		args = append(args, filter.PartyIDs)
		argN++
	}

	if v := strings.TrimSpace(filter.CustomerID); v != "" {
		where = append(where, fmt.Sprintf("((metadata->>'customer_id') = $%d OR (metadata->>'tenant_party_id') = $%d)", argN, argN))
		args = append(args, v)
		argN++
	}
	if v := strings.TrimSpace(filter.CustomerName); v != "" {
		where = append(where, fmt.Sprintf("(COALESCE(metadata->>'customer_name','') ILIKE $%d OR COALESCE(metadata->>'description','') ILIKE $%d)", argN, argN))
		args = append(args, "%"+v+"%")
		argN++
	}
	if v := strings.TrimSpace(filter.DealID); v != "" {
		where = append(where, fmt.Sprintf("((metadata->>'deal_id') = $%d OR (metadata->>'contract_id') = $%d)", argN, argN))
		args = append(args, v)
		argN++
	}

	amountExpr := "COALESCE((metadata->>'total_amount')::numeric, (metadata->>'amount')::numeric, 0)"
	if filter.MinAmount != nil {
		where = append(where, amountExpr+fmt.Sprintf(" >= $%d", argN))
		args = append(args, *filter.MinAmount)
		argN++
	}
	if filter.MaxAmount != nil {
		where = append(where, amountExpr+fmt.Sprintf(" <= $%d", argN))
		args = append(args, *filter.MaxAmount)
		argN++
	}

	if filter.DueFrom != nil {
		where = append(where, fmt.Sprintf("(metadata->>'due_date')::timestamptz >= $%d", argN))
		args = append(args, *filter.DueFrom)
		argN++
	}
	if filter.DueTo != nil {
		where = append(where, fmt.Sprintf("(metadata->>'due_date')::timestamptz <= $%d", argN))
		args = append(args, *filter.DueTo)
		argN++
	}

	if filter.PaidFrom != nil {
		where = append(where, fmt.Sprintf("NULLIF(metadata->>'paid_at','')::timestamptz >= $%d", argN))
		args = append(args, *filter.PaidFrom)
		argN++
	}
	if filter.PaidTo != nil {
		where = append(where, fmt.Sprintf("NULLIF(metadata->>'paid_at','')::timestamptz <= $%d", argN))
		args = append(args, *filter.PaidTo)
		argN++
	}

	if v := strings.TrimSpace(filter.PaymentMethod); v != "" {
		where = append(where, fmt.Sprintf("(metadata->>'payment_method') = $%d", argN))
		args = append(args, v)
		argN++
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")
	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.charges "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.charges %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.charges
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (
		    (metadata->>'status') = 'OVERDUE'
		    OR ((metadata->>'status') IN ('PENDING','PARTIALLY_PAID') AND (metadata->>'due_date')::timestamptz < NOW())
		  )
		ORDER BY (metadata->>'due_date')::timestamptz ASC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	if len(ids) == 0 {
		return nil
	}
	_, err := r.db.ExecContext(ctx, `
		UPDATE financial.charges
		SET metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text), true),
		    updated_at = NOW()
		WHERE tenant_id = $2
		  AND deleted_at IS NULL
		  AND id::text = ANY($3)
	`, string(status), tenantID, ids)
	return err
}

func (r *chargePostgresRepository) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	if len(ids) == 0 {
		return []*charge.Charge{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.charges
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND id::text = ANY($2)
	`, tenantID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0, len(ids))
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM financial.charges
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'status') = 'PENDING'
		  AND (metadata->>'due_date')::timestamptz < NOW()
		ORDER BY (metadata->>'due_date')::timestamptz ASC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c charge.Charge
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

// ListPendingNeedsReconcile returns PENDING charges that haven't been touched
// by either the billing.paid webhook or a previous reconcile tick within the
// last sinceMinutes window. The partial index
// idx_finance_charges_pending_needs_reconcile (migration 20260527120200)
// covers the predicate. NULLS FIRST in the index puts never-reconciled
// charges at the front of the queue.
func (r *chargePostgresRepository) ListPendingNeedsReconcile(ctx context.Context, tenantID string, sinceMinutes int, batchLimit int64) ([]*charge.Charge, error) {
	if sinceMinutes <= 0 {
		sinceMinutes = 60
	}
	if batchLimit <= 0 {
		batchLimit = 200
	}
	// $3 is a minutes count cast to an interval inside SQL — keeps the query
	// plan stable instead of injecting an INTERVAL literal per call.
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata, last_reconciled_at
		FROM financial.charges
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'status') = 'PENDING'
		  AND (last_reconciled_at IS NULL OR last_reconciled_at < NOW() - ($3 || ' minutes')::interval)
		ORDER BY last_reconciled_at NULLS FIRST, created_at ASC
		LIMIT $2
	`, tenantID, batchLimit, sinceMinutes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		var lastReconciledAt sql.NullTime
		if err := rows.Scan(&metadata, &lastReconciledAt); err != nil {
			return nil, err
		}
		var c charge.Charge
		if err := json.Unmarshal(metadata, &c); err != nil {
			return nil, err
		}
		if lastReconciledAt.Valid {
			t := lastReconciledAt.Time
			c.LastReconciledAt = &t
		}
		out = append(out, &c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// TouchReconciledAt stamps last_reconciled_at = NOW() on the charge so the
// next polling tick within the sinceMinutes window skips it. Only touches
// the column — metadata is left alone so this is a cheap write and can't
// race with concurrent jsonb edits.
func (r *chargePostgresRepository) TouchReconciledAt(ctx context.Context, tenantID, chargeID string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE financial.charges
		SET last_reconciled_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
	`, chargeID, tenantID)
	return err
}

func (r *chargePostgresRepository) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	rows, err := r.db.QueryServiceRows(ctx, `
		SELECT DISTINCT tenant_id::text
		FROM financial.charges
		WHERE deleted_at IS NULL
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *chargePostgresRepository) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	if dealID == "" || accountID == "" {
		return []*charge.Charge{}, nil
	}

	whereRole := "(metadata->>'tenant_party_id') = $2"
	if strings.EqualFold(role, "owner") {
		whereRole = "(metadata->>'owner_id') = $2"
	}

	query := fmt.Sprintf(`
		SELECT metadata
		FROM financial.charges
		WHERE deleted_at IS NULL
		  AND ((metadata->>'contract_id') = $1 OR (metadata->>'deal_id') = $1)
		  AND %s
		ORDER BY (metadata->>'due_date')::timestamptz DESC
	`, whereRole)

	rows, err := r.db.QueryContext(ctx, query, dealID, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*charge.Charge, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var c charge.Charge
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

func (r *chargePostgresRepository) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	rows, err := r.db.QueryContext(ctx, `
		WITH base AS (
			SELECT
				GREATEST(0, DATE_PART('day', NOW()::timestamptz - (metadata->>'due_date')::timestamptz))::int AS days_overdue,
				COALESCE((metadata->>'total_amount')::numeric, 0) AS amount
			FROM financial.charges
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'status') IN ('OVERDUE','PENDING','PARTIALLY_PAID')
			  AND (metadata->>'due_date')::timestamptz < NOW()
		)
		SELECT
			CASE
				WHEN days_overdue BETWEEN 0 AND 30 THEN '0-30'
				WHEN days_overdue BETWEEN 31 AND 60 THEN '31-60'
				WHEN days_overdue BETWEEN 61 AND 90 THEN '61-90'
				ELSE '90+'
			END AS bucket,
			COUNT(1)::int AS cnt,
			COALESCE(SUM(amount), 0)::float8 AS total_debt
		FROM base
		GROUP BY 1
		ORDER BY 1
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	buckets := map[string]*charge.AgingBucket{
		"0-30":  {Label: "0-30", MinDays: 0, MaxDays: 30},
		"31-60": {Label: "31-60", MinDays: 31, MaxDays: 60},
		"61-90": {Label: "61-90", MinDays: 61, MaxDays: 90},
		"90+":   {Label: "90+", MinDays: 91, MaxDays: -1},
	}

	for rows.Next() {
		var label string
		var cnt int
		var totalDebt float64
		if err := rows.Scan(&label, &cnt, &totalDebt); err != nil {
			return nil, err
		}
		if b, ok := buckets[label]; ok {
			b.Count = cnt
			b.TotalDebt = totalDebt
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]charge.AgingBucket, 0, 4)
	out = append(out, *buckets["0-30"], *buckets["31-60"], *buckets["61-90"], *buckets["90+"])
	return out, nil
}

func (r *chargePostgresRepository) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	var stats charge.DelinquencyStats
	err := r.db.QueryRowContext(ctx, `
		WITH overdue AS (
			SELECT
				COALESCE((metadata->>'total_amount')::numeric, 0) AS amount,
				GREATEST(0, DATE_PART('day', NOW()::timestamptz - (metadata->>'due_date')::timestamptz))::float8 AS days
			FROM financial.charges
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'status') IN ('OVERDUE','PENDING','PARTIALLY_PAID')
			  AND (metadata->>'due_date')::timestamptz < NOW()
		)
		SELECT
			COUNT(1)::int AS total_overdue,
			COALESCE(SUM(amount), 0)::float8 AS total_debt,
			COALESCE(AVG(amount), 0)::float8 AS avg_debt,
			COALESCE(AVG(days), 0)::float8 AS avg_days
		FROM overdue
	`, tenantID).Scan(&stats.TotalOverdue, &stats.TotalDebtAmount, &stats.AverageDebtAmount, &stats.AverageDaysOverdue)
	if err != nil {
		return nil, err
	}
	stats.ActiveCollections = 0
	stats.RecoveryRate = 0
	return &stats, nil
}

// MarkPaidWithLock atomically settles a charge using SELECT ... FOR UPDATE so
// concurrent callers — multi-pod reconciliation, the billing.paid webhook,
// retries from the PSP — can race on the same row without ever producing a
// second "charge.paid" audit / commission / payout. The first transaction to
// acquire the row lock observes status='PENDING' (or PARTIALLY_PAID / OVERDUE)
// and flips it; any peer that arrives afterwards sees status='PAID' and exits
// idempotently with applied=false.
//
// Returns:
//   - (applied=true, charge, nil)  — this caller performed the transition.
//   - (applied=false, charge, nil) — peer already settled the row; safe to
//     short-circuit downstream side-effects (audit, payout orchestration).
//   - (false, nil, ErrChargeInvalidTransition) — row is in a terminal non-PAID
//     state (CANCELLED). Operator must resolve before retry.
func (r *chargePostgresRepository) MarkPaidWithLock(ctx context.Context, tenantID, chargeID string, paidAt time.Time, paidAmount float64, paymentMethod, externalRef string) (bool, *charge.Charge, error) {
	var applied bool
	var result charge.Charge
	err := r.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		var metadata []byte
		row := tx.QueryRowContext(ctx, `
			SELECT metadata
			FROM financial.charges
			WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
			FOR UPDATE
		`, chargeID, tenantID)
		if err := row.Scan(&metadata); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return fmt.Errorf("charge not found: %s", chargeID)
			}
			return err
		}
		if err := json.Unmarshal(metadata, &result); err != nil {
			return fmt.Errorf("decode charge metadata: %w", err)
		}

		switch result.Status {
		case charge.StatusPaid:
			// Peer pod already settled the row. Leave applied=false so the
			// caller skips audit and downstream orchestration.
			return nil
		case charge.StatusPending, charge.StatusPartiallyPaid, charge.StatusOverdue:
			// Allowed source states.
		default:
			return fmt.Errorf("%w: current status %q", charge.ErrChargeInvalidTransition, result.Status)
		}

		paid := paidAt
		money := valueobjects.NewMoneyFromFloat(paidAmount)
		result.PaidAt = &paid
		result.PaidAmount = &money
		result.PaymentMethod = paymentMethod
		if externalRef != "" {
			result.PaymentExternalRef = externalRef
		}
		result.UpdatedAt = time.Now()
		if paidAmount >= result.TotalAmount.Float() {
			result.Status = charge.StatusPaid
		} else {
			result.Status = charge.StatusPartiallyPaid
		}

		newMeta, err := json.Marshal(&result)
		if err != nil {
			return fmt.Errorf("encode charge metadata: %w", err)
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE financial.charges
			SET metadata = $1, updated_at = NOW()
			WHERE id = $2 AND tenant_id = $3
		`, string(newMeta), chargeID, tenantID); err != nil {
			return err
		}
		applied = true
		return nil
	})
	if err != nil {
		return false, nil, err
	}
	return applied, &result, nil
}
