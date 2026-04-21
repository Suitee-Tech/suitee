package repository

import (
	"context"
	"encoding/json"
	"fmt"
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
	return nil, fmt.Errorf("not implemented in postgres pilot")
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
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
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
