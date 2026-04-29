package broker

import (
	"context"
)

type Repository interface {
	GetByIDs(ctx context.Context, tenantID string, ids []string) (map[string]*Broker, error)
	GetByID(ctx context.Context, id string) (*Broker, error)
	Create(ctx context.Context, b *Broker) error
	Update(ctx context.Context, b *Broker) error
	SetPaused(ctx context.Context, brokerID, tenantID string, paused bool) (bool, error)
	Delete(ctx context.Context, id, tenantID string) error
	List(ctx context.Context, tenantID string) ([]*Broker, error)
	Search(ctx context.Context, tenantID string, filter BrokerFilter) ([]*Broker, int64, error)
	GetPerformance(ctx context.Context, brokerID, tenantID string) (*BrokerPerformance, error)
}

type BrokerPerformance struct {
	SalesVolume    float64 `json:"sales_volume"`
	ActiveLeads    int     `json:"active_leads"`
	ConversionRate float64 `json:"conversion_rate"`
}
