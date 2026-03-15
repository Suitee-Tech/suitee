package contract

// ContractSignedEvent represents the event when a contract is fully signed
type ContractSignedEvent struct {
	ContractID string `json:"contract_id"`
	DealID     string `json:"deal_id"`
	TenantID   string `json:"tenant_id"`
	SignedAt   string `json:"signed_at"`
}

func (e ContractSignedEvent) Name() string {
	return "contract.signed"
}

func (e ContractSignedEvent) Payload() interface{} {
	return e
}
