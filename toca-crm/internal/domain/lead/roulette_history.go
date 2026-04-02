package lead

import "time"

// RouletteHistory registra decisões de distribuição (fonte de verdade: CRM).
type RouletteHistory struct {
	ID           string    `json:"id" bson:"_id"`
	TenantID     string    `json:"tenant_id" bson:"tenant_id"`
	LeadID       string    `json:"lead_id" bson:"lead_id"`
	FromBrokerID string    `json:"from_broker_id,omitempty" bson:"from_broker_id,omitempty"`
	ToBrokerID   string    `json:"to_broker_id" bson:"to_broker_id"`
	Stage        string    `json:"stage" bson:"stage"`   // normalmente status do lead (NEW, QUALIFIED, ...)
	Method       string    `json:"method" bson:"method"` // sequential, load_balance, etc.
	Reason       string    `json:"reason,omitempty" bson:"reason,omitempty"`
	CreatedAt    time.Time `json:"created_at" bson:"created_at"`
}

