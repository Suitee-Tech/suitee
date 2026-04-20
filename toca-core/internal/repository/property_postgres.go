package repository

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca/pkg/database"
)

type propertyPostgresRepository struct {
	db *database.PostgresDB
}

// NewPropertyPostgresRepository creates a new property repository backed by PostgreSQL
func NewPropertyPostgresRepository(db *database.PostgresDB) PropertyRepository {
	return &propertyPostgresRepository{
		db: db,
	}
}

func (r *propertyPostgresRepository) Create(ctx context.Context, p *property.Property) error {
	tenantID, ok := ctx.Value("tenant_id").(string)
	if !ok || tenantID == "" {
		return fmt.Errorf("unauthorized: tenant_id ausente no contexto")
	}

	p.TenantID = tenantID

	// Serializa o objeto property inteiro no JSONB metadata temporariamente
	// Na migração real, os campos seriam normalizados nas colunas SQL.
	metadataBytes, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("failed to serialize property metadata: %w", err)
	}

	query := `
		INSERT INTO core.properties (tenant_id, title, price, status, type, metadata)
		VALUES ($1, $2, $3, $4, $5, $6)
		RETURNING id, created_at, updated_at
	`

	// Exemplo simplificado extraindo preço e título do objeto
	price := 0.0
	if p.Pricing.SalePrice != nil {
		price = p.Pricing.SalePrice.CurrentAmount
	}

	var createdAt, updatedAt string
	err = r.db.QueryRowContext(ctx, query,
		tenantID,
		p.Title,
		price,
		p.Status,
		p.PropertyType,
		metadataBytes,
	).Scan(&p.ID, &createdAt, &updatedAt)

	if err != nil {
		return fmt.Errorf("erro ao inserir propriedade no postgres: %w", err)
	}

	return nil
}

func (r *propertyPostgresRepository) GetByID(ctx context.Context, id, tenantID string) (*property.Property, error) {
	// Em RLS puro, não precisaríamos passar tenantID no filtro, mas passamos por segurança.
	ctxTenantID, ok := ctx.Value("tenant_id").(string)
	if !ok || ctxTenantID == "" {
		// Fallback ou erro
		ctxTenantID = tenantID
	}

	query := `SELECT metadata FROM core.properties WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`

	var metadataBytes []byte
	err := r.db.QueryRowContext(ctx, query, id, ctxTenantID).Scan(&metadataBytes)
	if err != nil {
		return nil, fmt.Errorf("property not found or access denied: %w", err)
	}

	var p property.Property
	if err := json.Unmarshal(metadataBytes, &p); err != nil {
		return nil, fmt.Errorf("failed to unmarshal property metadata: %w", err)
	}

	return &p, nil
}

func (r *propertyPostgresRepository) GetByIDs(ctx context.Context, ids []string, tenantID string) ([]*property.Property, error) {
	// Implementação stub para piloto
	return nil, fmt.Errorf("GetByIDs not implemented yet in Postgres pilot")
}

func (r *propertyPostgresRepository) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	// Implementação stub para piloto
	return nil, 0, fmt.Errorf("GetAll not implemented yet in Postgres pilot")
}

func (r *propertyPostgresRepository) Update(ctx context.Context, p *property.Property) error {
	tenantID, ok := ctx.Value("tenant_id").(string)
	if !ok || tenantID == "" {
		return fmt.Errorf("unauthorized: tenant_id ausente no contexto")
	}

	metadataBytes, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("failed to serialize property metadata: %w", err)
	}

	query := `
		UPDATE core.properties
		SET title = $1, status = $2, type = $3, metadata = $4
		WHERE id = $5 AND tenant_id = $6 AND deleted_at IS NULL
	`

	res, err := r.db.ExecContext(ctx, query, p.Title, p.Status, p.PropertyType, metadataBytes, p.ID, tenantID)
	if err != nil {
		return fmt.Errorf("failed to update property in postgres: %w", err)
	}

	rows, _ := res.RowsAffected()
	if rows == 0 {
		return fmt.Errorf("property not found or no changes made")
	}

	return nil
}

func (r *propertyPostgresRepository) Delete(ctx context.Context, id, tenantID string) error {
	ctxTenantID, ok := ctx.Value("tenant_id").(string)
	if !ok || ctxTenantID == "" {
		ctxTenantID = tenantID
	}

	query := `
		UPDATE core.properties
		SET deleted_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
	`

	res, err := r.db.ExecContext(ctx, query, id, ctxTenantID)
	if err != nil {
		return fmt.Errorf("failed to delete property in postgres: %w", err)
	}

	rows, _ := res.RowsAffected()
	if rows == 0 {
		return fmt.Errorf("property not found or already deleted")
	}

	return nil
}
