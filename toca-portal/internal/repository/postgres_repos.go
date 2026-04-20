package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/domain/lead"
	"github.com/oginoino/toca/toca-portal/internal/domain/sync"
	"github.com/oginoino/toca/pkg/database"
)

type integrationPostgresRepository struct {
	db *database.PostgresDB
}

func NewIntegrationPostgresRepository(db *database.PostgresDB) integration.Repository {
	return &integrationPostgresRepository{db: db}
}

func (r *integrationPostgresRepository) Create(ctx context.Context, integ *integration.PortalIntegration) error {
	integ.CreatedAt = time.Now()
	metadata, _ := json.Marshal(integ)
	query := `INSERT INTO portal.integrations (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, integ.ID, integ.TenantID, metadata).Scan(&integ.CreatedAt)
}

func (r *integrationPostgresRepository) GetByID(ctx context.Context, id string) (*integration.PortalIntegration, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM portal.integrations WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("integration not found: %w", err)
	}
	var i integration.PortalIntegration
	json.Unmarshal(metadata, &i)
	return &i, nil
}

func (r *integrationPostgresRepository) Update(ctx context.Context, integ *integration.PortalIntegration) error {
	integ.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(integ)
	_, err := r.db.ExecContext(ctx, "UPDATE portal.integrations SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, integ.ID, integ.TenantID)
	return err
}

func (r *integrationPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM portal.integrations WHERE id = $1", id)
	return err
}

func (r *integrationPostgresRepository) ListByTenant(ctx context.Context, tenantID string) ([]*integration.PortalIntegration, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *integrationPostgresRepository) ListActive(ctx context.Context) ([]*integration.PortalIntegration, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *integrationPostgresRepository) GetByFeedToken(ctx context.Context, token string) (*integration.PortalIntegration, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *integrationPostgresRepository) GetByTenantAndPortal(ctx context.Context, tenantID string, portal integration.PortalType) (*integration.PortalIntegration, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}


type syncPostgresRepository struct {
	db *database.PostgresDB
}

func NewSyncPostgresRepository(db *database.PostgresDB) sync.Repository {
	return &syncPostgresRepository{db: db}
}

func (r *syncPostgresRepository) Create(ctx context.Context, s *sync.PortalSync) error {
	metadata, _ := json.Marshal(s)
	query := `INSERT INTO portal.sync_history (id, tenant_id, metadata) VALUES ($1, $2, $3)`
	_, err := r.db.ExecContext(ctx, query, s.ID, s.TenantID, metadata)
	return err
}

func (r *syncPostgresRepository) Update(ctx context.Context, s *sync.PortalSync) error {
	metadata, _ := json.Marshal(s)
	_, err := r.db.ExecContext(ctx, "UPDATE portal.sync_history SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, s.ID, s.TenantID)
	return err
}

func (r *syncPostgresRepository) GetLatestByIntegrationID(ctx context.Context, integrationID string) (*sync.PortalSync, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *syncPostgresRepository) ListByIntegrationID(ctx context.Context, integrationID string, limit, offset int64) ([]*sync.PortalSync, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}


type portalLeadPostgresRepository struct {
	db *database.PostgresDB
}

func NewPortalLeadPostgresRepository(db *database.PostgresDB) lead.Repository {
	return &portalLeadPostgresRepository{db: db}
}

func (r *portalLeadPostgresRepository) Create(ctx context.Context, pl *lead.PortalLead) error {
	metadata, _ := json.Marshal(pl)
	query := `INSERT INTO portal.leads (id, tenant_id, metadata) VALUES ($1, $2, $3)`
	_, err := r.db.ExecContext(ctx, query, pl.ID, pl.TenantID, metadata)
	return err
}

func (r *portalLeadPostgresRepository) Update(ctx context.Context, pl *lead.PortalLead) error {
	metadata, _ := json.Marshal(pl)
	_, err := r.db.ExecContext(ctx, "UPDATE portal.leads SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, pl.ID, pl.TenantID)
	return err
}

func (r *portalLeadPostgresRepository) GetByPortalAndContact(ctx context.Context, portalID, email, phone string) (*lead.PortalLead, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *portalLeadPostgresRepository) List(ctx context.Context, tenantID, status, portalID string, limit, offset int64) ([]*lead.PortalLead, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *portalLeadPostgresRepository) ListByTenant(ctx context.Context, tenantID string, limit, offset int64) ([]*lead.PortalLead, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *portalLeadPostgresRepository) ListByIntegration(ctx context.Context, tenantID, integrationID string, limit, offset int64) ([]*lead.PortalLead, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *portalLeadPostgresRepository) FindDuplicate(ctx context.Context, tenantID, portalID, email, phone, propertyID string) (*lead.PortalLead, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *portalLeadPostgresRepository) GetStats(ctx context.Context, tenantID string) (int64, map[string]int64, error) {
	return 0, nil, fmt.Errorf("not implemented in postgres pilot")
}


type feedCachePostgresRepository struct {
	db *database.PostgresDB
}

func NewFeedCachePostgresRepository(db *database.PostgresDB) integration.FeedCacheRepository {
	return &feedCachePostgresRepository{db: db}
}

func (r *feedCachePostgresRepository) Get(ctx context.Context, integrationID string) (*integration.FeedCache, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *feedCachePostgresRepository) Set(ctx context.Context, cache *integration.FeedCache) error {
	return fmt.Errorf("not implemented in postgres pilot")
}
