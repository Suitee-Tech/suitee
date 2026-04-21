package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/oginoino/toca/pkg/database"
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
	return r.db.QueryRowContext(ctx, query, l.ID, l.TenantID, metadata).Scan(&l.CreatedAt)
}

func (r *leadPostgresRepository) GetByID(ctx context.Context, id string) (*lead.Lead, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM crm.leads WHERE id = $1", id).Scan(&metadata)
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
		WHERE tenant_id = $1 AND (metadata->>'AccountID') = $2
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
	_, err := r.db.ExecContext(ctx, "UPDATE crm.leads SET metadata = $1 WHERE id = $2", metadata, l.ID)
	return err
}

func (r *leadPostgresRepository) AssignBrokerIfUnassigned(ctx context.Context, leadID, tenantID, brokerID, details string) (bool, error) {
	// Dummy logic for Postgres pilot to allow compilation
	return false, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM crm.leads WHERE id = $1", id)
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
	where.WriteString(" WHERE tenant_id = $1")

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
	return 0, nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) GetActiveLeadCountsByBroker(ctx context.Context, tenantID string, brokerIDs []string) (map[string]int, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) ListForSLARedirect(ctx context.Context, tenantID string, statuses []string, tierID string, maxRetries int, cutoff time.Time, limit int64) ([]*lead.Lead, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) ReassignBrokerIfCurrent(ctx context.Context, leadID, tenantID, expectedBrokerID, newBrokerID, tierID, details string) (bool, error) {
	return false, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) CountUnassigned(ctx context.Context, tenantID string) (int64, error) {
	return 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *leadPostgresRepository) ListUnassigned(ctx context.Context, tenantID string, limit int64) ([]*lead.Lead, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
