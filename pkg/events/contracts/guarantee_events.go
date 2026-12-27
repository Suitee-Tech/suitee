package contracts

import "github.com/google/uuid"

// GuaranteeEventPayload carries non-sensitive rental guarantee lifecycle state
// across services (toca-financial, toca-ops, toca-comm). Internal bureau details
// and raw provider error payloads MUST NEVER be placed on this event.
type GuaranteeEventPayload struct {
	GuaranteeID    string `json:"guarantee_id"`
	DealID         string `json:"deal_id"`
	ContractID     string `json:"contract_id,omitempty"`
	TenantID       string `json:"tenant_id"`
	Type           string `json:"type"`
	LegalCategory  string `json:"legal_category"`
	Subtype        string `json:"subtype,omitempty"`
	PreviousStatus string `json:"previous_status,omitempty"`
	Status         string `json:"status"`
	PayoutMode     string `json:"payout_mode"`
	ProviderCode   string `json:"provider_code,omitempty"`
	PolicyOrRef    string `json:"policy_or_ref,omitempty"`
	ValidFrom      string `json:"valid_from,omitempty"`
	ValidUntil     string `json:"valid_until,omitempty"`
	DaysRemaining  int    `json:"days_remaining,omitempty"`
	OccurredAt     string `json:"occurred_at"`
}

type GuaranteeUpdatedEvent struct {
	EventIDVal string                `json:"event_id"`
	Data       GuaranteeEventPayload `json:"payload"`
}

func (e GuaranteeUpdatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e GuaranteeUpdatedEvent) Name() string          { return "deal.guarantee.updated" }
func (e GuaranteeUpdatedEvent) Payload() interface{}  { return e.Data }

type GuaranteeActivatedEvent struct {
	EventIDVal string                `json:"event_id"`
	Data       GuaranteeEventPayload `json:"payload"`
}

func (e GuaranteeActivatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e GuaranteeActivatedEvent) Name() string         { return "deal.guarantee.activated" }
func (e GuaranteeActivatedEvent) Payload() interface{} { return e.Data }

type GuaranteeExpiringEvent struct {
	EventIDVal string                `json:"event_id"`
	Data       GuaranteeEventPayload `json:"payload"`
}

func (e GuaranteeExpiringEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e GuaranteeExpiringEvent) Name() string         { return "deal.guarantee.expiring" }
func (e GuaranteeExpiringEvent) Payload() interface{} { return e.Data }

type GuaranteeUncoveredEvent struct {
	EventIDVal string                `json:"event_id"`
	Data       GuaranteeEventPayload `json:"payload"`
}

func (e GuaranteeUncoveredEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e GuaranteeUncoveredEvent) Name() string         { return "deal.guarantee.uncovered" }
func (e GuaranteeUncoveredEvent) Payload() interface{} { return e.Data }

// GuaranteePolicyUpdatedEventPayload notifies services caching tenant
// guarantee policies (toca-deal, toca-ops, toca-financial) to drop their entry
// immediately. Never carry secret_ref or provider credentials here.
type GuaranteePolicyUpdatedEventPayload struct {
	TenantID      string `json:"tenant_id"`
	Revision      int64  `json:"revision"`
	SchemaVersion int    `json:"schema_version"`
	UpdatedAt     string `json:"updated_at"`
	UpdatedBy     string `json:"updated_by,omitempty"`
}

type GuaranteePolicyUpdatedEvent struct {
	EventIDVal string                             `json:"event_id"`
	Data       GuaranteePolicyUpdatedEventPayload `json:"payload"`
}

func (e GuaranteePolicyUpdatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e GuaranteePolicyUpdatedEvent) Name() string         { return "tenant.guarantee_policy_updated" }
func (e GuaranteePolicyUpdatedEvent) Payload() interface{} { return e.Data }
