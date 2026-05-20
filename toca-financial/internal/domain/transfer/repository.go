package transfer

import (
	"context"
	"time"
)

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type SearchFilter struct {
	ContractID     string
	OwnerID        string
	BrokerID       string
	Status         string
	ReferenceMonth string
	MinAmount      *float64
	MaxAmount      *float64
	DateFrom       *time.Time
	DateTo         *time.Time
	Limit          int64
	Offset         int64
}

// PortalListFilter restringe o resultado de ListByOwnerLeadIDs (portal owner).
// Status e Year são opcionais — vazio = sem filtro.
type PortalListFilter struct {
	Status string // ex.: "PENDING" | "APPROVED" | "PROCESSED"
	Year   int    // YYYY; 0 = todos os anos
	Limit  int64
	Offset int64
}

type RepositoryInterface interface {
	Create(ctx context.Context, t *OwnerTransfer) error
	GetByID(ctx context.Context, tenantID, id string) (*OwnerTransfer, error)
	Update(ctx context.Context, t *OwnerTransfer) error
	List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*OwnerTransfer, int64, error)
	// ListByOwnerLeadIDs lista repasses cujo owner_id ∈ ownerLeadIDs.
	// Usado pelo portal cliente (#456) — a resolução account_id → leads
	// fica no caller (PortalTransferHandler.ListMine via CrossTenantRepository).
	// ownerLeadIDs vazio devolve lista vazia (não retorna todos os transfers
	// do tenant — sem filtro seria leak entre owners).
	ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter PortalListFilter) ([]*OwnerTransfer, int64, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status Status) error
	Search(ctx context.Context, tenantID string, filter SearchFilter) ([]*OwnerTransfer, int64, error)
}
