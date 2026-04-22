package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	appCtx "github.com/oginoino/toca/pkg/context"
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
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" && p.TenantID != "" {
		tenantID = p.TenantID
	}
	if tenantID == "" {
		return fmt.Errorf("tenant_id required")
	}

	p.TenantID = tenantID

	if p.ID == "" {
		p.ID = uuid.NewString()
	}

	metadataBytes, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("failed to serialize property metadata: %w", err)
	}

	query := `
		INSERT INTO core.properties (id, tenant_id, metadata)
		VALUES ($1, $2, $3)
		RETURNING id
	`

	err = r.db.QueryRowContext(ctx, query,
		p.ID,
		tenantID,
		string(metadataBytes),
	).Scan(&p.ID)

	if err != nil {
		return fmt.Errorf("erro ao inserir propriedade no postgres: %w", err)
	}

	return nil
}

func (r *propertyPostgresRepository) GetByID(ctx context.Context, id, tenantID string) (*property.Property, error) {
	ctxTenantID, _ := appCtx.GetTenantID(ctx)
	if ctxTenantID == "" {
		ctxTenantID = tenantID
	}

	query := `SELECT id, metadata FROM core.properties WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL`

	var dbID string
	var metadataBytes []byte
	err := r.db.QueryRowContext(ctx, query, id, ctxTenantID).Scan(&dbID, &metadataBytes)
	if err != nil {
		return nil, fmt.Errorf("property not found or access denied: %w", err)
	}

	var p property.Property
	if err := json.Unmarshal(metadataBytes, &p); err != nil {
		return nil, fmt.Errorf("failed to unmarshal property metadata: %w", err)
	}
	if p.ID == "" {
		p.ID = dbID
	}

	return &p, nil
}

func (r *propertyPostgresRepository) GetByIDs(ctx context.Context, ids []string, tenantID string) ([]*property.Property, error) {
	ctxTenantID, _ := appCtx.GetTenantID(ctx)
	if ctxTenantID == "" {
		ctxTenantID = tenantID
	}
	if ctxTenantID == "" {
		return nil, fmt.Errorf("tenant_id required")
	}

	q, err := database.NewJSONBQuery(r.db, "core", "properties", true)
	if err != nil {
		return nil, err
	}
	rows, err := q.GetByIDs(ctx, ctxTenantID, ids)
	if err != nil {
		return nil, err
	}

	out := make([]*property.Property, 0, len(rows))
	for _, row := range rows {
		var p property.Property
		if err := json.Unmarshal(row.Metadata, &p); err != nil {
			return nil, err
		}
		if p.ID == "" {
			p.ID = row.ID
		}
		if p.TenantID == "" {
			p.TenantID = ctxTenantID
		}
		out = append(out, &p)
	}
	return out, nil
}

func (r *propertyPostgresRepository) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	tenantID := filter.TenantID
	if tenantID == "" {
		tenantID, _ = appCtx.GetTenantID(ctx)
	}
	if tenantID == "" {
		return nil, 0, fmt.Errorf("tenant_id required")
	}

	limit := filter.Limit
	if limit <= 0 {
		limit = 10
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []interface{}{tenantID}
	argPos := 2

	if filter.Query != "" {
		where = append(where, "metadata->>'title' ILIKE $"+fmt.Sprint(argPos))
		args = append(args, "%"+filter.Query+"%")
		argPos++
	}
	if filter.Status != "" {
		where = append(where, "metadata->>'status' = $"+fmt.Sprint(argPos))
		args = append(args, string(filter.Status))
		argPos++
	}
	if filter.PropertyType != "" {
		where = append(where, "metadata->>'property_type' = $"+fmt.Sprint(argPos))
		args = append(args, string(filter.PropertyType))
		argPos++
	}
	if filter.ListingType != "" {
		where = append(where, "metadata->>'listing_type' = $"+fmt.Sprint(argPos))
		args = append(args, string(filter.ListingType))
		argPos++
	}
	if filter.AvailableFor != "" {
		where = append(where, "metadata->'available_for' @> $"+fmt.Sprint(argPos)+"::jsonb")
		args = append(args, fmt.Sprintf(`["%s"]`, string(filter.AvailableFor)))
		argPos++
	}
	if filter.OwnerID != "" {
		where = append(where, "metadata->'owners' @> $"+fmt.Sprint(argPos)+"::jsonb")
		args = append(args, fmt.Sprintf(`[{"lead_id":"%s"}]`, filter.OwnerID))
		argPos++
	}
	if filter.CapturingBrokerID != "" {
		where = append(where, "metadata->'capturing_brokers' @> $"+fmt.Sprint(argPos)+"::jsonb")
		args = append(args, fmt.Sprintf(`[{"broker_id":"%s"}]`, filter.CapturingBrokerID))
		argPos++
	}
	if filter.InterestedLeadID != "" {
		where = append(where, "metadata->'interested_leads' @> $"+fmt.Sprint(argPos)+"::jsonb")
		args = append(args, fmt.Sprintf(`[{"lead_id":"%s"}]`, filter.InterestedLeadID))
		argPos++
	}
	if filter.MinPrice != nil {
		where = append(where, "COALESCE((metadata#>>'{pricing,sale_price,current_amount}')::numeric, (metadata#>>'{pricing,rent_price,current_amount}')::numeric, 0) >= $"+fmt.Sprint(argPos))
		args = append(args, *filter.MinPrice)
		argPos++
	}
	if filter.MaxPrice != nil {
		where = append(where, "COALESCE((metadata#>>'{pricing,sale_price,current_amount}')::numeric, (metadata#>>'{pricing,rent_price,current_amount}')::numeric, 0) <= $"+fmt.Sprint(argPos))
		args = append(args, *filter.MaxPrice)
		argPos++
	}

	whereSQL := strings.Join(where, " AND ")

	var total int64
	countQuery := "SELECT COUNT(1) FROM core.properties WHERE " + whereSQL
	if err := r.db.QueryRowContext(ctx, countQuery, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	listQuery := "SELECT id, metadata FROM core.properties WHERE " + whereSQL + " ORDER BY created_at DESC LIMIT $" + fmt.Sprint(argPos) + " OFFSET $" + fmt.Sprint(argPos+1)
	args = append(args, limit, offset)

	rows, err := r.db.QueryContext(ctx, listQuery, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	result := make([]*property.Property, 0)
	for rows.Next() {
		var dbID string
		var metadata []byte
		if err := rows.Scan(&dbID, &metadata); err != nil {
			return nil, 0, err
		}
		var p property.Property
		if err := json.Unmarshal(metadata, &p); err != nil {
			return nil, 0, err
		}
		if p.ID == "" {
			p.ID = dbID
		}
		result = append(result, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}

	return result, total, nil
}

func (r *propertyPostgresRepository) Update(ctx context.Context, p *property.Property) error {
	tenantID, _ := appCtx.GetTenantID(ctx)
	if tenantID == "" && p.TenantID != "" {
		tenantID = p.TenantID
	}
	if tenantID == "" {
		return fmt.Errorf("tenant_id required")
	}

	metadataBytes, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("failed to serialize property metadata: %w", err)
	}

	query := `
		UPDATE core.properties
		SET metadata = $1, updated_at = NOW()
		WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL
	`

	res, err := r.db.ExecContext(ctx, query, string(metadataBytes), p.ID, tenantID)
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
	ctxTenantID, _ := appCtx.GetTenantID(ctx)
	if ctxTenantID == "" {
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
