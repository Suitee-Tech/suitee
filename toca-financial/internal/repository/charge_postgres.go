package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/pkg/database"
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
	query := `INSERT INTO financial.charges (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, c.ID, c.TenantID, metadata).Scan(&c.CreatedAt)
}

func (r *chargePostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM financial.charges WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("charge not found: %w", err)
	}
	var c charge.Charge
	json.Unmarshal(metadata, &c)
	return &c, nil
}

func (r *chargePostgresRepository) Update(ctx context.Context, c *charge.Charge) error {
	c.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(c)
	_, err := r.db.ExecContext(ctx, "UPDATE financial.charges SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, c.ID, c.TenantID)
	return err
}

func (r *chargePostgresRepository) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *chargePostgresRepository) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
