package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
)

// leadPostgresRepository acts as a dummy/stub repository reading directly from crm.leads schema for the pilot.
type leadPostgresRepository struct {
	db *database.PostgresDB
}

func NewLeadPostgresRepository(db *database.PostgresDB) *leadPostgresRepository {
	return &leadPostgresRepository{db: db}
}

func (r *leadPostgresRepository) GetInterest(ctx context.Context, tenantID, id string) (interface{}, error) {
	var raw []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata->'PropertyInterest'
		FROM crm.leads
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
	`, id, tenantID).Scan(&raw)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 {
		return nil, nil
	}
	return json.RawMessage(raw), nil
}

// Exists checks whether a non-deleted lead with the given id exists in the
// tenant. Used by DealService.Create to gate cross-tenant ID forgery.
func (r *leadPostgresRepository) Exists(ctx context.Context, tenantID, id string) (bool, error) {
	var exists bool
	err := r.db.QueryRowContext(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM crm.leads
			WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
		)
	`, id, tenantID).Scan(&exists)
	if err != nil {
		return false, err
	}
	return exists, nil
}

// propertyPostgresRepository acts as a dummy/stub repository reading directly from core.properties schema for the pilot.
type propertyPostgresRepository struct {
	db *database.PostgresDB
}

func NewPropertyPostgresRepository(db *database.PostgresDB) *propertyPostgresRepository {
	return &propertyPostgresRepository{db: db}
}

type SearchParams struct {
	Query       string
	ListingType string
	MinBedrooms *int
	MinPrice    *float64
	MaxPrice    *float64
	Limit       int64
	Offset      int64
}

func (r *propertyPostgresRepository) GetSummaryByID(ctx context.Context, tenantID, id string, dealType deal.Type) (*portal.PropertySummary, error) {
	dealTypeStr := string(dealType)
	var out portal.PropertySummary
	err := r.db.QueryRowContext(ctx, `
		SELECT
			id::text,
			metadata->>'title',
			TRIM(CONCAT(COALESCE(metadata#>>'{address,street}',''), ', ', COALESCE(metadata#>>'{address,number}',''))),
			COALESCE(metadata#>>'{address,neighborhood}',''),
			COALESCE(metadata#>>'{address,city}',''),
			COALESCE(metadata#>>'{address,state}',''),
			COALESCE(metadata#>>'{media,images,0,url}',''),
			CASE
				WHEN $3 = 'SALE' THEN COALESCE((metadata#>>'{pricing,sale_price,current_amount}')::numeric, 0)
				ELSE COALESCE((metadata#>>'{pricing,rent_price,current_amount}')::numeric, 0)
			END,
			COALESCE((metadata#>>'{features,bedrooms}')::int, 0),
			COALESCE((metadata#>>'{features,bathrooms}')::int, 0),
			COALESCE((metadata#>>'{features,parking_spaces}')::int, 0),
			COALESCE((metadata#>>'{areas,total_area_m2}')::numeric, 0),
			COALESCE(metadata->>'listing_type','')
		FROM core.properties
		WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
	`, id, tenantID, dealTypeStr).Scan(
		&out.ID,
		&out.Title,
		&out.Address,
		&out.Neighborhood,
		&out.City,
		&out.State,
		&out.ImageURL,
		&out.Price,
		&out.Bedrooms,
		&out.Bathrooms,
		&out.ParkingSpaces,
		&out.TotalAreaM2,
		&out.ListingType,
	)
	if err != nil {
		return nil, fmt.Errorf("property not found: %w", err)
	}
	return &out, nil
}

func (r *propertyPostgresRepository) ListRecommendations(ctx context.Context, tenantID string, dealType deal.Type, excludePropertyID string, interest interface{}, limit int64) ([]*portal.PropertySummary, error) {
	if limit <= 0 {
		limit = 10
	}

	listingType := "sale"
	if dealType == deal.TypeRent {
		listingType = "rent"
	}

	args := []any{tenantID, listingType, limit}
	where := "WHERE tenant_id = $1 AND deleted_at IS NULL AND (metadata->>'listing_type') = $2"
	if excludePropertyID != "" {
		where += " AND id::text <> $4"
		args = []any{tenantID, listingType, limit, excludePropertyID}
	}

	query := fmt.Sprintf(`
		SELECT
			id::text,
			metadata->>'title',
			TRIM(CONCAT(COALESCE(metadata#>>'{address,street}',''), ', ', COALESCE(metadata#>>'{address,number}',''))),
			COALESCE(metadata#>>'{address,neighborhood}',''),
			COALESCE(metadata#>>'{address,city}',''),
			COALESCE(metadata#>>'{address,state}',''),
			COALESCE(metadata#>>'{media,images,0,url}',''),
			CASE
				WHEN $2 = 'sale' THEN COALESCE((metadata#>>'{pricing,sale_price,current_amount}')::numeric, 0)
				ELSE COALESCE((metadata#>>'{pricing,rent_price,current_amount}')::numeric, 0)
			END,
			COALESCE((metadata#>>'{features,bedrooms}')::int, 0),
			COALESCE((metadata#>>'{features,bathrooms}')::int, 0),
			COALESCE((metadata#>>'{features,parking_spaces}')::int, 0),
			COALESCE((metadata#>>'{areas,total_area_m2}')::numeric, 0),
			COALESCE(metadata->>'listing_type','')
		FROM core.properties
		%s
		ORDER BY created_at DESC
		LIMIT $3
	`, where)

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*portal.PropertySummary, 0)
	for rows.Next() {
		var p portal.PropertySummary
		if err := rows.Scan(
			&p.ID,
			&p.Title,
			&p.Address,
			&p.Neighborhood,
			&p.City,
			&p.State,
			&p.ImageURL,
			&p.Price,
			&p.Bedrooms,
			&p.Bathrooms,
			&p.ParkingSpaces,
			&p.TotalAreaM2,
			&p.ListingType,
		); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *propertyPostgresRepository) Search(ctx context.Context, tenantID string, dealType deal.Type, params SearchParams) ([]*portal.PropertySummary, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 10
	}
	offset := params.Offset
	if offset < 0 {
		offset = 0
	}

	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2

	if s := strings.TrimSpace(params.Query); s != "" {
		where = append(where, fmt.Sprintf("(metadata->>'title') ILIKE $%d", argN))
		args = append(args, "%"+s+"%")
		argN++
	}

	if params.ListingType != "" {
		where = append(where, fmt.Sprintf("(metadata->>'listing_type') = $%d", argN))
		args = append(args, params.ListingType)
		argN++
	} else {
		listingType := "sale"
		if dealType == deal.TypeRent {
			listingType = "rent"
		}
		where = append(where, fmt.Sprintf("(metadata->>'listing_type') = $%d", argN))
		args = append(args, listingType)
		argN++
	}

	if params.MinBedrooms != nil {
		where = append(where, fmt.Sprintf("COALESCE((metadata#>>'{features,bedrooms}')::int, 0) >= $%d", argN))
		args = append(args, *params.MinBedrooms)
		argN++
	}

	priceExpr := "COALESCE((metadata#>>'{pricing,sale_price,current_amount}')::numeric, (metadata#>>'{pricing,rent_price,current_amount}')::numeric, 0)"
	if dealType == deal.TypeRent {
		priceExpr = "COALESCE((metadata#>>'{pricing,rent_price,current_amount}')::numeric, (metadata#>>'{pricing,sale_price,current_amount}')::numeric, 0)"
	}

	if params.MinPrice != nil {
		where = append(where, fmt.Sprintf("%s >= $%d", priceExpr, argN))
		args = append(args, *params.MinPrice)
		argN++
	}
	if params.MaxPrice != nil {
		where = append(where, fmt.Sprintf("%s <= $%d", priceExpr, argN))
		args = append(args, *params.MaxPrice)
	}

	whereSQL := "WHERE " + strings.Join(where, " AND ")
	args = append(args, limit, offset)

	query := fmt.Sprintf(`
		SELECT
			id::text,
			metadata->>'title',
			TRIM(CONCAT(COALESCE(metadata#>>'{address,street}',''), ', ', COALESCE(metadata#>>'{address,number}',''))),
			COALESCE(metadata#>>'{address,neighborhood}',''),
			COALESCE(metadata#>>'{address,city}',''),
			COALESCE(metadata#>>'{address,state}',''),
			COALESCE(metadata#>>'{media,images,0,url}',''),
			%s,
			COALESCE((metadata#>>'{features,bedrooms}')::int, 0),
			COALESCE((metadata#>>'{features,bathrooms}')::int, 0),
			COALESCE((metadata#>>'{features,parking_spaces}')::int, 0),
			COALESCE((metadata#>>'{areas,total_area_m2}')::numeric, 0),
			COALESCE(metadata->>'listing_type','')
		FROM core.properties
		%s
		ORDER BY created_at DESC
		LIMIT $%d OFFSET $%d
	`, priceExpr, whereSQL, len(args)-1, len(args))

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*portal.PropertySummary, 0)
	for rows.Next() {
		var p portal.PropertySummary
		if err := rows.Scan(
			&p.ID,
			&p.Title,
			&p.Address,
			&p.Neighborhood,
			&p.City,
			&p.State,
			&p.ImageURL,
			&p.Price,
			&p.Bedrooms,
			&p.Bathrooms,
			&p.ParkingSpaces,
			&p.TotalAreaM2,
			&p.ListingType,
		); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
