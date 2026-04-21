package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/document"
)

type documentPostgresRepository struct {
	db *database.PostgresDB
}

func NewDocumentPostgresRepository(db *database.PostgresDB) document.RepositoryInterface {
	return &documentPostgresRepository{db: db}
}

func (r *documentPostgresRepository) Create(ctx context.Context, d *document.Document) error {
	if d.ID == "" {
		d.ID = uuid.NewString()
	}
	d.CreatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	query := `INSERT INTO deal.documents (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, d.ID, d.TenantID, metadata).Scan(&d.CreatedAt)
}

func (r *documentPostgresRepository) GetByID(ctx context.Context, id string) (*document.Document, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM deal.documents WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("document not found: %w", err)
	}
	var d document.Document
	json.Unmarshal(metadata, &d)
	return &d, nil
}

func (r *documentPostgresRepository) Update(ctx context.Context, d *document.Document) error {
	d.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	_, err := r.db.ExecContext(ctx, "UPDATE deal.documents SET metadata = $1 WHERE id = $2", metadata, d.ID)
	return err
}

func (r *documentPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM deal.documents WHERE id = $1 AND tenant_id = $2", id, tenantID)
	return err
}

func (r *documentPostgresRepository) ListByContract(ctx context.Context, contractID, tenantID string) ([]*document.Document, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *documentPostgresRepository) ListByEntity(ctx context.Context, entityID string, entityType document.EntityType, tenantID string) ([]*document.Document, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *documentPostgresRepository) List(ctx context.Context, tenantID string, filters document.ListFilters) ([]*document.Document, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *documentPostgresRepository) Search(ctx context.Context, tenantID, query string, limit, offset int64) ([]*document.Document, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}
