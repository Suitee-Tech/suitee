package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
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
	return r.db.QueryRowContext(ctx, query, d.ID, d.TenantID, metadata).Scan(&d.CreatedAt)
}

func (r *dealPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.deals WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("deal not found: %w", err)
	}
	var d deal.Deal
	json.Unmarshal(metadata, &d)
	return &d, nil
}

func (r *dealPostgresRepository) Update(ctx context.Context, d *deal.Deal) error {
	d.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	_, err := r.db.ExecContext(ctx, "UPDATE deal.deals SET metadata = $1 WHERE id = $2", metadata, d.ID)
	return err
}

func (r *dealPostgresRepository) Delete(ctx context.Context, tenantID, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM deal.deals WHERE id = $1 AND tenant_id = $2", id, tenantID)
	return err
}

func (r *dealPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) GetByIDScoped(ctx context.Context, tenantID, id, accountID string) (*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) DeleteScoped(ctx context.Context, tenantID, id, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) ListScoped(ctx context.Context, tenantID, accountID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) ListByCustomerIDsScoped(ctx context.Context, tenantID, accountID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) FindBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) FindBySignerIdentity(ctx context.Context, document, email string) ([]*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) GetStats(ctx context.Context, tenantID string) (int64, float64, error) {
	return 0, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) GetStatsScoped(ctx context.Context, tenantID, accountID string) (int64, float64, error) {
	return 0, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) FindByPartyAccountID(ctx context.Context, accountID string) ([]*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) FindByPartyEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *dealPostgresRepository) FindByPartyLeadID(ctx context.Context, leadID string) ([]*deal.Deal, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
