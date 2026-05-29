package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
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

// ─────────────────────────────────────────────────────────────────────────
// Cross-company co-brokering — operate-shared-content feature.
//
// CrossPartnership is a LOCAL projection of a core.partnerships row, decoded
// from its metadata JSONB. toca-deal does not import the toca-core partnership
// domain — it reads the cross-schema row directly (same pilot pattern as
// toca-financial/internal/repository/cross_postgres.go) and only needs the
// slice the co-brokering check consumes: the granted permission scopes and the
// sharing config (AllowCoBrokering).
//
// The JSONB shape is whatever toca-core's PartnershipRepository persists via
// json.Marshal(*partnership.Partnership) — the json tags on that struct.
// ─────────────────────────────────────────────────────────────────────────

type CrossPartnership struct {
	ID          string                       `json:"id"`
	RequesterID string                       `json:"requester_id"`
	TargetID    string                       `json:"target_id"`
	Type        string                       `json:"type"`
	Status      string                       `json:"status"`
	Permissions []CrossPartnershipPermission `json:"permissions"`
	Sharing     CrossPartnershipSharing      `json:"sharing_config"`
}

// CrossPartnershipPermission mirrors partnership.Permission.
type CrossPartnershipPermission struct {
	Scope       string `json:"scope"`
	AccessLevel string `json:"access_level"`
}

// CrossPartnershipSharing mirrors partnership.SharingConfig.
type CrossPartnershipSharing struct {
	ShareOwnerContact   bool     `json:"share_owner_contact"`
	AllowCoBrokering    bool     `json:"allow_co_brokering"`
	SharedPropertyTypes []string `json:"shared_property_types"`
	SharedRegions       []string `json:"shared_regions"`
}

// GrantsScope reports whether the agreement grants the given scope at the
// `view` access level (the level the shared-content feature requires).
func (p *CrossPartnership) GrantsScope(scope string) bool {
	if p == nil {
		return false
	}
	for _, perm := range p.Permissions {
		if perm.Scope == scope && perm.AccessLevel == "view" {
			return true
		}
	}
	return false
}

// CrossTenantRepository exposes minimal cross-schema lookups against schemas
// owned by other services. Same pilot pattern as toca-financial's cross repo:
// every schema lives in the same Postgres instance, so we read core.properties
// / crm.leads / core.partnerships directly. Swap for HTTP clients if the
// modules ever split into distinct databases — the interface stays the same.
type CrossTenantRepository interface {
	// PropertyOwnerTenant returns the tenant_id that owns a property. Used
	// to detect a cross-company deal (the property's owner tenant differs
	// from the closing deal's tenant). Returns sql.ErrNoRows-wrapped error
	// when the property does not exist or is soft-deleted.
	PropertyOwnerTenant(ctx context.Context, propertyID string) (string, error)

	// LeadOwnerTenant returns the tenant_id that owns a lead. Same purpose
	// as PropertyOwnerTenant for the lead-shared path.
	LeadOwnerTenant(ctx context.Context, leadID string) (string, error)

	// ActivePartnershipBetween returns the ACTIVE partnership between two
	// companies (in either direction), or nil when none exists.
	ActivePartnershipBetween(ctx context.Context, companyA, companyB string) (*CrossPartnership, error)
}

type crossPostgresRepository struct {
	db *database.PostgresDB
}

func NewCrossPostgresRepository(db *database.PostgresDB) CrossTenantRepository {
	return &crossPostgresRepository{db: db}
}

func (r *crossPostgresRepository) PropertyOwnerTenant(ctx context.Context, propertyID string) (string, error) {
	if propertyID == "" {
		return "", errors.New("property_id required")
	}
	var tenantID string
	err := r.db.QueryRowContext(ctx, `
		SELECT tenant_id::text
		FROM core.properties
		WHERE id = $1 AND deleted_at IS NULL
	`, propertyID).Scan(&tenantID)
	if err != nil {
		return "", err
	}
	return tenantID, nil
}

func (r *crossPostgresRepository) LeadOwnerTenant(ctx context.Context, leadID string) (string, error) {
	if leadID == "" {
		return "", errors.New("lead_id required")
	}
	var tenantID string
	err := r.db.QueryRowContext(ctx, `
		SELECT tenant_id::text
		FROM crm.leads
		WHERE id = $1 AND deleted_at IS NULL
	`, leadID).Scan(&tenantID)
	if err != nil {
		return "", err
	}
	return tenantID, nil
}

func (r *crossPostgresRepository) ActivePartnershipBetween(ctx context.Context, companyA, companyB string) (*CrossPartnership, error) {
	if companyA == "" || companyB == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM core.partnerships
		WHERE status = 'active'
		  AND deleted_at IS NULL
		  AND (
		        (requester_id::text = $1 AND target_id::text = $2)
		     OR (requester_id::text = $2 AND target_id::text = $1)
		      )
		ORDER BY created_at DESC
		LIMIT 1
	`, companyA, companyB).Scan(&metadata)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var p CrossPartnership
	if err := json.Unmarshal(metadata, &p); err != nil {
		return nil, err
	}
	return &p, nil
}
