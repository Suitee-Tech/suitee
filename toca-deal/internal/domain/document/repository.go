package document

import "context"

type RepositoryInterface interface {
	Create(ctx context.Context, d *Document) error
	GetByID(ctx context.Context, id string) (*Document, error)
	Update(ctx context.Context, d *Document) error
	Delete(ctx context.Context, id, tenantID string) error

	// Query by contract (backward compat)
	ListByContract(ctx context.Context, contractID, tenantID string) ([]*Document, error)

	// Query by entity (generic linking)
	ListByEntity(ctx context.Context, entityID string, entityType EntityType, tenantID string) ([]*Document, error)

	// Full list with filters and pagination
	List(ctx context.Context, tenantID string, filters ListFilters) ([]*Document, int64, error)

	// Search by name/tags
	Search(ctx context.Context, tenantID, query string, limit, offset int64) ([]*Document, int64, error)
}

// ListFilters holds query parameters for listing documents
type ListFilters struct {
	ContractID string
	EntityID   string
	EntityType EntityType
	Category   Category
	Status     DocumentStatus
	Source     Source
	Limit      int64
	Offset     int64
}
