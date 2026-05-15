package deal

import (
	"context"
	"time"

	"github.com/jmoiron/sqlx"
)

type DealFilter struct {
	Limit  int64
	Offset int64

	Status Status
	Type   Type

	MinValue *float64
	MaxValue *float64

	PropertyID      string
	PropertyAddress string

	PartyName  string
	PartyEmail string
	LeadID     string

	BrokerID      string
	BrokerScopeID string

	CreatedFrom *time.Time
	CreatedTo   *time.Time

	Search string

	CustomerIDs []string
}

type Repository interface {
	Create(ctx context.Context, deal *Deal) error
	GetByID(ctx context.Context, tenantID, id string) (*Deal, error)
	GetByIDScoped(ctx context.Context, tenantID, id, accountID string) (*Deal, error)
	// GetByIDInTx mirrors GetByID but reads via the caller's transaction so
	// callers already inside RunInTx don't acquire a second pool connection
	// (which under load can self-deadlock the pool when N+ concurrent
	// transactions each need a 2nd conn). Use when the read is part of a
	// tx that's about to call UpdateInTx.
	GetByIDInTx(ctx context.Context, tx *sqlx.Tx, tenantID, id string) (*Deal, error)
	Update(ctx context.Context, deal *Deal) error
	// UpdateInTx mirrors Update but joins the caller's transaction so the
	// deal Update can be batched with another write in the same tx
	// (typically an EnqueueOutboxInTx call). Audit P0.1 follow-up.
	UpdateInTx(ctx context.Context, tx *sqlx.Tx, deal *Deal) error
	Delete(ctx context.Context, tenantID, id string) error
	DeleteScoped(ctx context.Context, tenantID, id, accountID string) error
	List(ctx context.Context, tenantID string, limit, offset int64) ([]*Deal, int64, error)
	ListScoped(ctx context.Context, tenantID, accountID string, limit, offset int64) ([]*Deal, int64, error)
	FindByPartyAccountID(ctx context.Context, accountID string) ([]*Deal, error)
	FindByPartyEmail(ctx context.Context, email string) ([]*Deal, error)
	FindByPartyLeadID(ctx context.Context, leadID string) ([]*Deal, error)
	ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64) ([]*Deal, int64, error)
	ListByCustomerIDsScoped(ctx context.Context, tenantID, accountID string, customerIDs []string, limit, offset int64) ([]*Deal, int64, error)
	FindBySignerEmail(ctx context.Context, email string) ([]*Deal, error)
	FindBySignerIdentity(ctx context.Context, document, email string) ([]*Deal, error)
	GetStats(ctx context.Context, tenantID string) (int64, float64, error)
	GetStatsScoped(ctx context.Context, tenantID, accountID string) (int64, float64, error)
	Search(ctx context.Context, tenantID string, filter DealFilter) ([]*Deal, int64, error)
}
