package contracts

import "github.com/google/uuid"

type ProposalSentEventPayload struct {
	DealID             string   `json:"deal_id"`
	TenantID           string   `json:"tenant_id"`
	ProposalID         string   `json:"proposal_id"`
	Value              float64  `json:"value"`
	CustomerAccountIDs []string `json:"customer_account_ids"`
	// CustomerEmails carrega os e-mails das partes cliente (buyer/tenant)
	// que AINDA não têm conta de portal — o consumidor notifica por e-mail
	// direto, sem in-app. Aditivo (beta de e-mail transacional, F4).
	CustomerEmails []string `json:"customer_emails,omitempty"`
}

type ProposalSentEvent struct {
	EventIDVal string                   `json:"event_id"`
	Data       ProposalSentEventPayload `json:"payload"`
}

func (e ProposalSentEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e ProposalSentEvent) Name() string { return "proposal.sent" }

func (e ProposalSentEvent) Payload() interface{} { return e.Data }

type ProposalRespondedEventPayload struct {
	DealID            string   `json:"deal_id"`
	TenantID          string   `json:"tenant_id"`
	ProposalID        string   `json:"proposal_id"`
	Action            string   `json:"action"`
	CustomerAccountID string   `json:"customer_account_id"`
	DealValue         *float64 `json:"deal_value,omitempty"`
}

type ProposalRespondedEvent struct {
	EventIDVal string                        `json:"event_id"`
	Data       ProposalRespondedEventPayload `json:"payload"`
}

func (e ProposalRespondedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e ProposalRespondedEvent) Name() string { return "proposal.responded" }

func (e ProposalRespondedEvent) Payload() interface{} { return e.Data }
