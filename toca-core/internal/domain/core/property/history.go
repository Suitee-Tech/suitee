package property

import "time"

type PriceKind string

const (
	PriceKindSale PriceKind = "sale"
	PriceKindRent PriceKind = "rent"
)

// PriceHistoryEntry records an individual sale or rent asking price point for a property,
// along with the absolute and percentage variation relative to the previous price.
type PriceHistoryEntry struct {
	ID             string    `json:"id"`
	TenantID       string    `json:"tenant_id,omitempty"`
	PropertyID     string    `json:"property_id"`
	PriceKind      PriceKind `json:"price_kind"`
	PreviousAmount *float64  `json:"previous_amount,omitempty"`
	NewAmount      float64   `json:"new_amount"`
	DeltaAmount    float64   `json:"delta_amount"`
	DeltaPct       *float64  `json:"delta_pct,omitempty"`
	Currency       string    `json:"currency"`
	Source         string    `json:"source"`
	ChangedBy      string    `json:"changed_by,omitempty"`
	ChangedByName  string    `json:"changed_by_name,omitempty"`
	Notes          string    `json:"notes,omitempty"`
	RecordedAt     time.Time `json:"recorded_at"`
}

// OwnerHistoryEntry records an ownership period (current or historical) for a property.
type OwnerHistoryEntry struct {
	ID         string     `json:"id"`
	TenantID   string     `json:"tenant_id,omitempty"`
	PropertyID string     `json:"property_id"`
	LeadID     string     `json:"lead_id"`
	OwnerName  string     `json:"owner_name,omitempty"`
	OwnerType  string     `json:"owner_type"`
	Percentage *float64   `json:"percentage,omitempty"`
	StartedAt  time.Time  `json:"started_at"`
	EndedAt    *time.Time `json:"ended_at,omitempty"`
	IsCurrent  bool       `json:"is_current"`
	Reason     string     `json:"reason"`
	DealID     string     `json:"deal_id,omitempty"`
	ContractID string     `json:"contract_id,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

// PropertyHistoryResponse bundles chronological price and owner histories for PropertyDetails.
type PropertyHistoryResponse struct {
	PropertyID   string               `json:"property_id"`
	PriceHistory []*PriceHistoryEntry `json:"price_history"`
	OwnerHistory []*OwnerHistoryEntry `json:"owner_history"`
}
