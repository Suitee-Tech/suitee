package repository

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"github.com/oginoino/toca/toca-deal/internal/domain/portal"
	"github.com/oginoino/toca/pkg/database"
)

// leadPostgresRepository acts as a dummy/stub repository reading directly from crm.leads schema for the pilot.
type leadPostgresRepository struct {
	db *database.PostgresDB
}

func NewLeadPostgresRepository(db *database.PostgresDB) *leadPostgresRepository {
	return &leadPostgresRepository{db: db}
}

func (r *leadPostgresRepository) GetInterest(ctx context.Context, tenantID, id string) (interface{}, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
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
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *propertyPostgresRepository) ListRecommendations(ctx context.Context, tenantID string, dealType deal.Type, excludePropertyID string, interest interface{}, limit int64) ([]*portal.PropertySummary, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *propertyPostgresRepository) Search(ctx context.Context, tenantID string, dealType deal.Type, params SearchParams) ([]*portal.PropertySummary, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
