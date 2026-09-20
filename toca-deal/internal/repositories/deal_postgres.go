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
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

type dealPostgresRepository struct {
	db *database.PostgresDB
}

func NewDealPostgresRepository(db *database.PostgresDB) deal.Repository {
	return &dealPostgresRepository{db: db}
}

func (r *dealPostgresRepository) Create(ctx context.Context, d *deal.Deal) error {
	if d.ID == "" {
		d.ID = uuid.NewString()
	}
	d.CreatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	query := `INSERT INTO deal.deals (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, d.ID, d.TenantID, string(metadata)).Scan(&d.CreatedAt)
}

func (r *dealPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.deals WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("deal not found: %w", err)
	}
	var d deal.Deal
	_ = json.Unmarshal(metadata, &d)
	return &d, nil
}

// GetByIDInTx reads the deal via the caller's transaction. Required when the
// caller is already inside RunInTx and is about to UpdateInTx the same row —
// using the default pool here would acquire a second connection, and under
// load (many concurrent webhook subscribers each needing 2 conns) the pool
// can self-deadlock with every transaction holding one and waiting for
// another that will never come.
func (r *dealPostgresRepository) GetByIDInTx(ctx context.Context, tx *sqlx.Tx, tenantID, id string) (*deal.Deal, error) {
	if tx == nil {
		return nil, fmt.Errorf("transaction is nil; use GetByID for non-tx callers")
	}
	var metadata []byte
	err := tx.QueryRowxContext(ctx, "SELECT metadata FROM deal.deals WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("deal not found: %w", err)
	}
	var d deal.Deal
	_ = json.Unmarshal(metadata, &d)
	return &d, nil
}

func (r *dealPostgresRepository) Update(ctx context.Context, d *deal.Deal) error {
	d.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	// B12: `AND tenant_id` como defesa em profundidade — um agregado montado a
	// partir de corpo de requisição (sem leitura prévia) não pode sobrescrever a
	// linha de outro tenant.
	res, err := r.db.ExecContext(ctx, "UPDATE deal.deals SET metadata = $1 WHERE id = $2 AND tenant_id = $3", string(metadata), d.ID, d.TenantID)
	if err != nil {
		return err
	}
	// Falha ALTA (e não no-op silencioso): 0 linhas significa id inexistente ou
	// tenant divergente entre o agregado e a linha. Antes, sem o predicado de
	// tenant, esse caso gravava na linha de outro tenant.
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return fmt.Errorf("deal not updated: id=%s tenant=%s not found", d.ID, d.TenantID)
	}
	return nil
}

// UpdateInTx mirrors Update but executes against the caller-supplied
// transaction. Used by ContractService.SignContract so the contract
// Update + deal Update (party/signer mirror) + outbox event all commit
// or roll back together. Audit P0.1 follow-up.
func (r *dealPostgresRepository) UpdateInTx(ctx context.Context, tx *sqlx.Tx, d *deal.Deal) error {
	if tx == nil {
		return fmt.Errorf("transaction is nil; use Update for non-tx callers")
	}
	d.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	res, err := tx.ExecContext(ctx, "UPDATE deal.deals SET metadata = $1 WHERE id = $2 AND tenant_id = $3", string(metadata), d.ID, d.TenantID)
	if err != nil {
		return err
	}
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return fmt.Errorf("deal not updated in tx: id=%s tenant=%s not found", d.ID, d.TenantID)
	}
	return nil
}

func (r *dealPostgresRepository) Delete(ctx context.Context, tenantID, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE deal.deals SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	return err
}

func (r *dealPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return r.list(ctx, tenantID, "", nil, limit, offset)
}

func (r *dealPostgresRepository) GetByIDScoped(ctx context.Context, tenantID, id, accountID string) (*deal.Deal, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM deal.deals
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND (metadata->>'broker_id') = $3
	`, id, tenantID, accountID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("deal not found: %w", err)
	}
	var d deal.Deal
	_ = json.Unmarshal(metadata, &d)
	return &d, nil
}

func (r *dealPostgresRepository) DeleteScoped(ctx context.Context, tenantID, id, accountID string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE deal.deals
		SET deleted_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND (metadata->>'broker_id') = $3
	`, id, tenantID, accountID)
	return err
}

func (r *dealPostgresRepository) ListScoped(ctx context.Context, tenantID, accountID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return r.list(ctx, tenantID, accountID, nil, limit, offset)
}

func (r *dealPostgresRepository) ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return r.list(ctx, tenantID, "", customerIDs, limit, offset)
}

func (r *dealPostgresRepository) ListByCustomerIDsScoped(ctx context.Context, tenantID, accountID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return r.list(ctx, tenantID, accountID, customerIDs, limit, offset)
}

func (r *dealPostgresRepository) Search(ctx context.Context, tenantID string, filter deal.DealFilter) ([]*deal.Deal, int64, error) {
	limit := filter.Limit
	if limit <= 0 {
		limit = 10
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}

	args := []any{tenantID}
	argN := 2
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}

	if filter.BrokerScopeID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'broker_id') = $%d", argN))
		args = append(args, filter.BrokerScopeID)
		argN++
	}
	if filter.BrokerID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'broker_id') = $%d", argN))
		args = append(args, filter.BrokerID)
		argN++
	}
	if filter.Status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, string(filter.Status))
		argN++
	}
	if filter.Type != "" {
		where = append(where, fmt.Sprintf("(metadata->>'type') = $%d", argN))
		args = append(args, string(filter.Type))
		argN++
	}

	if filter.MinValue != nil {
		where = append(where, fmt.Sprintf("COALESCE((metadata->>'value')::numeric, 0) >= $%d", argN))
		args = append(args, *filter.MinValue)
		argN++
	}
	if filter.MaxValue != nil {
		where = append(where, fmt.Sprintf("COALESCE((metadata->>'value')::numeric, 0) <= $%d", argN))
		args = append(args, *filter.MaxValue)
		argN++
	}

	addressExpr := "COALESCE(metadata#>>'{property,address,full}', metadata#>>'{property,address_full}', metadata->>'property_address', '')"

	if filter.PropertyID != "" {
		where = append(where, fmt.Sprintf("(metadata->>'property_id') = $%d", argN))
		args = append(args, filter.PropertyID)
		argN++
	}
	if v := strings.TrimSpace(filter.PropertyAddress); v != "" {
		where = append(where, fmt.Sprintf("%s ILIKE $%d", addressExpr, argN))
		args = append(args, "%"+v+"%")
		argN++
	}
	if v := strings.TrimSpace(filter.PartyName); v != "" {
		where = append(where, fmt.Sprintf("EXISTS (SELECT 1 FROM jsonb_array_elements(metadata->'parties') p WHERE p->>'name' ILIKE $%d)", argN))
		args = append(args, "%"+v+"%")
		argN++
	}
	if v := strings.TrimSpace(filter.PartyEmail); v != "" {
		where = append(where, fmt.Sprintf("(EXISTS (SELECT 1 FROM jsonb_array_elements(metadata->'parties') p WHERE p->>'email' ILIKE $%d) OR EXISTS (SELECT 1 FROM jsonb_array_elements(metadata->'signers') s WHERE s->>'email' ILIKE $%d))", argN, argN))
		args = append(args, "%"+v+"%")
		argN++
	}
	if v := strings.TrimSpace(filter.LeadID); v != "" {
		where = append(where, fmt.Sprintf("((metadata->>'lead_id') = $%d OR (metadata->>'customer_id') = $%d OR (metadata->>'owner_id') = $%d OR (metadata->'parties') @> jsonb_build_array(jsonb_build_object('lead_id', $%d::text)))", argN, argN, argN, argN))
		args = append(args, v)
		argN++
	}

	if filter.CreatedFrom != nil {
		where = append(where, fmt.Sprintf("created_at >= $%d", argN))
		args = append(args, *filter.CreatedFrom)
		argN++
	}
	if filter.CreatedTo != nil {
		where = append(where, fmt.Sprintf("created_at <= $%d", argN))
		args = append(args, *filter.CreatedTo)
		argN++
	}

	if len(filter.CustomerIDs) > 0 {
		where = append(where, fmt.Sprintf("(metadata->>'customer_id') = ANY($%d)", argN))
		args = append(args, filter.CustomerIDs)
		argN++
	}

	if s := strings.TrimSpace(filter.Search); s != "" {
		where = append(where, fmt.Sprintf("(%s ILIKE $%d OR EXISTS (SELECT 1 FROM jsonb_array_elements(metadata->'parties') p WHERE p->>'name' ILIKE $%d))", addressExpr, argN, argN))
		args = append(args, "%"+s+"%")
		argN++
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM deal.deals "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM deal.deals %s ORDER BY created_at DESC LIMIT $%d::bigint OFFSET $%d::bigint", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, 0, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *dealPostgresRepository) FindBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM deal.deals
		WHERE deleted_at IS NULL
		  AND (metadata->'signers') @> jsonb_build_array(jsonb_build_object('email', $1::text))
	`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *dealPostgresRepository) FindBySignerIdentity(ctx context.Context, document, email string) ([]*deal.Deal, error) {
	if document == "" && email == "" {
		return []*deal.Deal{}, nil
	}

	conds := make([]string, 0, 2)
	args := make([]any, 0, 2)
	argN := 1

	if document != "" {
		conds = append(conds, fmt.Sprintf("(metadata->'signers') @> jsonb_build_array(jsonb_build_object('account_id', $%d::text))", argN))
		args = append(args, document)
		argN++
	}
	if email != "" {
		conds = append(conds, fmt.Sprintf("(metadata->'signers') @> jsonb_build_array(jsonb_build_object('email', $%d::text))", argN))
		args = append(args, email)
	}

	query := "SELECT metadata FROM deal.deals WHERE deleted_at IS NULL AND (" + strings.Join(conds, " OR ") + ")"
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *dealPostgresRepository) GetStats(ctx context.Context, tenantID string) (int64, float64, error) {
	return r.getStats(ctx, tenantID, "")
}

func (r *dealPostgresRepository) GetStatsScoped(ctx context.Context, tenantID, accountID string) (int64, float64, error) {
	return r.getStats(ctx, tenantID, accountID)
}

func (r *dealPostgresRepository) FindByPartyAccountID(ctx context.Context, accountID string) ([]*deal.Deal, error) {
	if accountID == "" {
		return []*deal.Deal{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM deal.deals
		WHERE deleted_at IS NULL
		  AND (
		    (metadata->'parties') @> jsonb_build_array(jsonb_build_object('account_id', $1::text))
		    OR (metadata->'signers') @> jsonb_build_array(jsonb_build_object('account_id', $1::text))
		  )
	`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *dealPostgresRepository) FindByPartyEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	if email == "" {
		return []*deal.Deal{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM deal.deals
		WHERE deleted_at IS NULL
		  AND (
		    (metadata->'parties') @> jsonb_build_array(jsonb_build_object('email', $1::text))
		    OR (metadata->'signers') @> jsonb_build_array(jsonb_build_object('email', $1::text))
		  )
	`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *dealPostgresRepository) FindByPartyLeadID(ctx context.Context, leadID string) ([]*deal.Deal, error) {
	if leadID == "" {
		return []*deal.Deal{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM deal.deals
		WHERE deleted_at IS NULL
		  AND (metadata->'parties') @> jsonb_build_array(jsonb_build_object('lead_id', $1::text))
	`, leadID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *dealPostgresRepository) list(ctx context.Context, tenantID string, brokerID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	args := []any{tenantID}
	argN := 2
	where := "WHERE tenant_id = $1 AND deleted_at IS NULL"

	if brokerID != "" {
		where += fmt.Sprintf(" AND (metadata->>'broker_id') = $%d", argN)
		args = append(args, brokerID)
		argN++
	}
	if len(customerIDs) > 0 {
		where += fmt.Sprintf(" AND (metadata->>'customer_id') = ANY($%d)", argN)
		args = append(args, customerIDs)
		argN++
	}

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM deal.deals "+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM deal.deals %s ORDER BY created_at DESC LIMIT $%d::bigint OFFSET $%d::bigint", where, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*deal.Deal, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var d deal.Deal
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, 0, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

func (r *dealPostgresRepository) getStats(ctx context.Context, tenantID string, brokerID string) (int64, float64, error) {
	args := []any{tenantID}
	argN := 2
	where := "WHERE tenant_id = $1 AND deleted_at IS NULL"
	if brokerID != "" {
		where += fmt.Sprintf(" AND (metadata->>'broker_id') = $%d", argN)
		args = append(args, brokerID)
	}

	var proposals int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM deal.deals "+where+" AND (metadata->>'status') = 'PROPOSAL'", args...).Scan(&proposals); err != nil {
		return 0, 0, err
	}

	var sales float64
	_ = r.db.QueryRowContext(ctx, `
		SELECT COALESCE(SUM((metadata->>'value')::numeric), 0)
		FROM deal.deals
		`+where+`
		  AND (metadata->>'status') = 'CONVERTED'
		  AND date_trunc('month', (metadata->>'updated_at')::timestamptz) = date_trunc('month', NOW())
	`, args...).Scan(&sales)

	return proposals, sales, nil
}
