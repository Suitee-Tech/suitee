package contract

type BrokerParticipationPayload struct {
	BrokerID   string  `json:"broker_id"`
	Role       string  `json:"role"`
	Percentage float64 `json:"percentage"`
}

// ContractSignedEvent represents the event when a contract is fully signed
type ContractSignedEvent struct {
	ContractID           string                       `json:"contract_id"`
	DealID               string                       `json:"deal_id"`
	TenantID             string                       `json:"tenant_id"`
	SignedAt             string                       `json:"signed_at"`
	Type                 string                       `json:"type"`
	Value                float64                      `json:"value"`
	CommissionPct        float64                      `json:"commission_pct"`
	CustomerID           string                       `json:"customer_id"`
	OwnerID              string                       `json:"owner_id"`
	PropertyID           string                       `json:"property_id"`
	BrokerParticipations []BrokerParticipationPayload `json:"broker_participations"`
}

func (e ContractSignedEvent) Name() string {
	return "contract.signed"
}

func (e ContractSignedEvent) Payload() interface{} {
	return e
}

func (e ContractSignedEvent) EventID() string {
	return ""
}
