package charge

import (
	"context"
	"time"
)

//go:generate mockgen -source=repository.go -destination=mocks/repository_mock.go

type SearchFilter struct {
	ContractID     string
	ReferenceMonth string
	Status         string

	PartyIDs []string

	CustomerID   string
	CustomerName string
	DealID       string

	MinAmount *float64
	MaxAmount *float64

	DueFrom  *time.Time
	DueTo    *time.Time
	PaidFrom *time.Time
	PaidTo   *time.Time

	PaymentMethod string

	Limit  int64
	Offset int64
}

type RepositoryInterface interface {
	Create(ctx context.Context, c *Charge) error
	GetByID(ctx context.Context, tenantID, id string) (*Charge, error)
	Update(ctx context.Context, c *Charge) error
	List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*Charge, int64, error)
	Search(ctx context.Context, tenantID string, filter SearchFilter) ([]*Charge, int64, error)
	ListOverdue(ctx context.Context, tenantID string) ([]*Charge, error)
	BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status Status) error
	ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*Charge, error)
	ListPendingPastDue(ctx context.Context, tenantID string) ([]*Charge, error)
	ListDistinctTenantIDs(ctx context.Context) ([]string, error)
	ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*Charge, error)
	AgingReport(ctx context.Context, tenantID string) ([]AgingBucket, error)
	GetDelinquencyStats(ctx context.Context, tenantID string) (*DelinquencyStats, error)
}

// AgingBucket represents a group of overdue charges by age range
type AgingBucket struct {
	Label     string  `json:"label"`
	MinDays   int     `json:"min_days"`
	MaxDays   int     `json:"max_days"`
	Count     int     `json:"count"`
	TotalDebt float64 `json:"total_debt"`
}

// DelinquencyStats represents dashboard KPIs for delinquency management
type DelinquencyStats struct {
	TotalOverdue       int     `json:"total_overdue"`
	TotalDebtAmount    float64 `json:"total_debt_amount"`
	AverageDebtAmount  float64 `json:"average_debt_amount"`
	AverageDaysOverdue float64 `json:"average_days_overdue"`
	ActiveCollections  int     `json:"active_collections"`
	RecoveryRate       float64 `json:"recovery_rate"`
}
