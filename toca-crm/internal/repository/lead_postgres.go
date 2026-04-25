package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type leadPostgresRepository struct {
	db *database.PostgresDB
}

func NewLeadPostgresRepository(db *database.PostgresDB) *leadPostgresRepository {
	return &leadPostgresRepository{db: db}
}

func (r *leadPostgresRepository) Create(ctx context.Context, l *lead.Lead) error {
	if l.ID == "" {
		l.ID = uuid.NewString()
	}
	metadata, _ := json.Marshal(l)
	query := `INSERT INTO crm.leads (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, l.ID, l.TenantID, string(metadata)).Scan(&l.CreatedAt)
}

func (r *leadPostgresRepository) GetByID(ctx context.Context, id string) (*lead.Lead, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM crm.leads WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("lead not found: %w", err)
	}
	var l lead.Lead
	json.Unmarshal(metadata, &l)
	return &l, nil
}

func (r *leadPostgresRepository) ListByAccountID(ctx context.Context, tenantID, accountID string, limit int64) ([]*lead.Lead, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM crm.leads
		WHERE tenant_id = $1 AND (metadata->>'AccountID') = $2 AND deleted_at IS NULL
		ORDER BY created_at DESC
		LIMIT $3
	`, tenantID, accountID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	leads := make([]*lead.Lead, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var l lead.Lead
		if err := json.Unmarshal(metadata, &l); err != nil {
			return nil, err
		}
		leads = append(leads, &l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return leads, nil
}

func (r *leadPostgresRepository) Update(ctx context.Context, l *lead.Lead) error {
	l.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(l)
	_, err := r.db.ExecContext(ctx, "UPDATE crm.leads SET metadata = $1, updated_at = NOW() WHERE id = $2 AND deleted_at IS NULL", string(metadata), l.ID)
	return err
}

func (r *leadPostgresRepository) Patch(ctx context.Context, leadID, tenantID string, expectedUpdatedAt *time.Time, updates map[string]interface{}) (*lead.Lead, bool, error) {
	if leadID == "" || tenantID == "" {
		return nil, false, fmt.Errorf("lead_id and tenant_id are required")
	}
	if len(updates) == 0 {
		l, err := r.GetByID(ctx, leadID)
		if err != nil {
			return nil, false, err
		}
		return l, true, nil
	}

	args := make([]any, 0, len(updates)+4)
	argN := 1
	expr := "metadata"

	keys := make([]string, 0, len(updates))
	for k := range updates {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, k := range keys {
		v := updates[k]
		b, err := json.Marshal(v)
		if err != nil {
			return nil, false, err
		}
		expr = fmt.Sprintf("jsonb_set(%s, '{%s}', $%d::jsonb, true)", expr, k, argN)
		args = append(args, string(b))
		argN++
	}

	now := time.Now().UTC()
	expr = fmt.Sprintf("jsonb_set(%s, '{UpdatedAt}', to_jsonb($%d::timestamptz), true)", expr, argN)
	args = append(args, now)
	argN++

	idArg := argN
	args = append(args, leadID)
	argN++
	tenantArg := argN
	args = append(args, tenantID)
	argN++

	where := fmt.Sprintf("WHERE id = $%d AND tenant_id = $%d AND deleted_at IS NULL", idArg, tenantArg)
	if expectedUpdatedAt != nil {
		expArg := argN
		args = append(args, *expectedUpdatedAt)
		where += fmt.Sprintf(" AND updated_at = $%d", expArg)
	}

	var metadata []byte
	err := r.db.QueryRowContext(ctx, "UPDATE crm.leads SET metadata = "+expr+", updated_at = NOW() "+where+" RETURNING metadata", args...).Scan(&metadata)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, false, nil
		}
		return nil, false, err
	}

	var l lead.Lead
	if err := json.Unmarshal(metadata, &l); err != nil {
		return nil, false, err
	}
	l.UpdatedAt = now
	return &l, true, nil
}

func (r *leadPostgresRepository) AssignBrokerIfUnassigned(ctx context.Context, leadID, tenantID, brokerID, details string) (bool, error) {
	res, err := r.db.ExecContext(ctx, `
		UPDATE crm.leads
		SET metadata = jsonb_set(
			jsonb_set(metadata, '{AssignedBrokerID}', to_jsonb($1::text), true),
			'{UpdatedAt}', to_jsonb(NOW()::timestamptz), true
		),
		    updated_at = NOW()
		WHERE id = $2
		  AND tenant_id = $3
		  AND COALESCE(metadata->>'AssignedBrokerID','') = ''
		  AND deleted_at IS NULL
	`, brokerID, leadID, tenantID)
	if err != nil {
		return false, err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return affected > 0, nil
}

func (r *leadPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE crm.leads SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL", id)
	return err
}

func (r *leadPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool, brokerID string) ([]*lead.Lead, int64, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}

	args := make([]interface{}, 0, 8)
	args = append(args, tenantID)
	argN := 2

	var where strings.Builder
	where.WriteString(" WHERE tenant_id = $1 AND deleted_at IS NULL")

	if status != "" {
		where.WriteString(fmt.Sprintf(" AND (metadata->>'Status') = $%d", argN))
		args = append(args, status)
		argN++
	}

	if s := strings.TrimSpace(search); s != "" {
		where.WriteString(fmt.Sprintf(" AND ((metadata->>'Name') ILIKE $%d OR (metadata->>'Email') ILIKE $%d OR (metadata->>'Phone') ILIKE $%d)", argN, argN, argN))
		args = append(args, "%"+s+"%")
		argN++
	}

	if role != "" {
		where.WriteString(fmt.Sprintf(" AND (metadata->>'Role') = $%d", argN))
		args = append(args, role)
		argN++
	}

	if isClient != nil {
		where.WriteString(fmt.Sprintf(" AND (metadata->>'IsClient') = $%d", argN))
		args = append(args, fmt.Sprintf("%t", *isClient))
		argN++
	}

	if brokerID != "" {
		where.WriteString(fmt.Sprintf(" AND ((metadata->>'AssignedBrokerID') = $%d OR COALESCE(metadata->>'AssignedBrokerID','') = '')", argN))
		args = append(args, brokerID)
		argN++
	}

	var total int64
	countQuery := "SELECT COUNT(*) FROM crm.leads" + where.String()
	if err := r.db.QueryRowContext(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	where.WriteString(fmt.Sprintf(" ORDER BY created_at DESC LIMIT $%d OFFSET $%d", argN, argN+1))
	args = append(args, limit, offset)

	query := "SELECT metadata FROM crm.leads" + where.String()
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	result := make([]*lead.Lead, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var l lead.Lead
		if err := json.Unmarshal(metadata, &l); err != nil {
			return nil, 0, err
		}
		result = append(result, &l)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	return result, total, nil
}

func (r *leadPostgresRepository) GetStats(ctx context.Context, tenantID string, brokerID string) (int64, map[string]int64, float64, error) {
	args := []any{tenantID}
	argN := 2
	where := "WHERE tenant_id = $1 AND deleted_at IS NULL"
	if brokerID != "" {
		where += fmt.Sprintf(" AND (metadata->>'AssignedBrokerID') = $%d", argN)
		args = append(args, brokerID)
	}

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM crm.leads "+where, args...).Scan(&total); err != nil {
		return 0, nil, 0, err
	}

	rows, err := r.db.QueryContext(ctx, "SELECT (metadata->>'Status') AS status, COUNT(1) FROM crm.leads "+where+" GROUP BY (metadata->>'Status')", args...)
	if err != nil {
		return 0, nil, 0, err
	}
	defer rows.Close()

	statusCounts := map[string]int64{}
	var converted int64
	for rows.Next() {
		var status string
		var cnt int64
		if err := rows.Scan(&status, &cnt); err != nil {
			return 0, nil, 0, err
		}
		statusCounts[status] = cnt
		if status == string(lead.LeadStatusConverted) {
			converted = cnt
		}
	}
	if err := rows.Err(); err != nil {
		return 0, nil, 0, err
	}

	conversion := 0.0
	if total > 0 {
		conversion = float64(converted) / float64(total)
	}
	return total, statusCounts, conversion, nil
}

func (r *leadPostgresRepository) GetActiveLeadCountsByBroker(ctx context.Context, tenantID string, brokerIDs []string) (map[string]int, error) {
	if len(brokerIDs) == 0 {
		return map[string]int{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT (metadata->>'AssignedBrokerID') AS broker_id, COUNT(1)
		FROM crm.leads
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'AssignedBrokerID') = ANY($2)
		  AND COALESCE(metadata->>'Status','') NOT IN ('CONVERTED','LOST')
		GROUP BY (metadata->>'AssignedBrokerID')
	`, tenantID, brokerIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]int{}
	for rows.Next() {
		var id string
		var cnt int
		if err := rows.Scan(&id, &cnt); err != nil {
			return nil, err
		}
		if id != "" {
			out[id] = cnt
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *leadPostgresRepository) ListForSLARedirect(ctx context.Context, tenantID string, statuses []string, tierID string, maxRetries int, cutoff time.Time, limit int64) ([]*lead.Lead, error) {
	if limit <= 0 {
		limit = 50
	}
	if len(statuses) == 0 {
		statuses = []string{string(lead.LeadStatusPendingAcceptance)}
	}

	rows, err := r.db.QueryServiceRows(ctx, `
		SELECT metadata
		FROM crm.leads
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'Status') = ANY($2)
		  AND COALESCE((metadata->>'RouletteRetries')::int, 0) < $3
		  AND (metadata->>'AssignedAt')::timestamptz <= $4
		ORDER BY (metadata->>'AssignedAt')::timestamptz ASC
		LIMIT $5
	`, tenantID, statuses, maxRetries, cutoff, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*lead.Lead, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var l lead.Lead
		if err := json.Unmarshal(metadata, &l); err != nil {
			return nil, err
		}
		out = append(out, &l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *leadPostgresRepository) ReassignBrokerIfCurrent(ctx context.Context, leadID, tenantID, expectedBrokerID, newBrokerID, tierID, details string) (bool, error) {
	pool := r.db.ServicePool
	if pool == nil {
		pool = r.db.GetPool()
	}

	res, err := pool.Exec(ctx, `
		UPDATE crm.leads
		SET metadata = jsonb_set(metadata, '{AssignedBrokerID}', to_jsonb($1::text), true),
		    updated_at = NOW()
		WHERE id = $2
		  AND tenant_id = $3
		  AND (metadata->>'AssignedBrokerID') = $4
		  AND deleted_at IS NULL
	`, newBrokerID, leadID, tenantID, expectedBrokerID)
	if err != nil {
		return false, err
	}
	return res.RowsAffected() > 0, nil
}

func (r *leadPostgresRepository) CountUnassigned(ctx context.Context, tenantID string) (int64, error) {
	var total int64
	err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1)
		FROM crm.leads
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND COALESCE(metadata->>'AssignedBrokerID','') = ''
		  AND COALESCE(metadata->>'IsClient','false') = 'false'
	`, tenantID).Scan(&total)
	return total, err
}

func (r *leadPostgresRepository) ListUnassigned(ctx context.Context, tenantID string, limit int64) ([]*lead.Lead, error) {
	if limit <= 0 {
		limit = 50
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM crm.leads
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND COALESCE(metadata->>'AssignedBrokerID','') = ''
		  AND COALESCE(metadata->>'IsClient','false') = 'false'
		ORDER BY created_at DESC
		LIMIT $2
	`, tenantID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*lead.Lead, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var l lead.Lead
		if err := json.Unmarshal(metadata, &l); err != nil {
			return nil, err
		}
		out = append(out, &l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
