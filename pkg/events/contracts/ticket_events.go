package contracts

import "github.com/google/uuid"

type TicketCreatedEventPayload struct {
	TicketID          string `json:"ticket_id"`
	DealID            string `json:"deal_id"`
	TenantID          string `json:"tenant_id"`
	CustomerAccountID string `json:"customer_account_id"`
	Type              string `json:"type"`
	Category          string `json:"category"`
	Subject           string `json:"subject"`
}

type TicketCreatedEvent struct {
	EventIDVal string                    `json:"event_id"`
	Data       TicketCreatedEventPayload `json:"payload"`
}

func (e TicketCreatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e TicketCreatedEvent) Name() string { return "ticket.created" }

func (e TicketCreatedEvent) Payload() interface{} { return e.Data }

type TicketStatusChangedEventPayload struct {
	TicketID          string `json:"ticket_id"`
	DealID            string `json:"deal_id"`
	TenantID          string `json:"tenant_id"`
	OldStatus         string `json:"old_status"`
	NewStatus         string `json:"new_status"`
	CustomerAccountID string `json:"customer_account_id"`
	AssignedToID      string `json:"assigned_to_id"`
}

type TicketStatusChangedEvent struct {
	EventIDVal string                          `json:"event_id"`
	Data       TicketStatusChangedEventPayload `json:"payload"`
}

func (e TicketStatusChangedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e TicketStatusChangedEvent) Name() string { return "ticket.status_changed" }

func (e TicketStatusChangedEvent) Payload() interface{} { return e.Data }

type TicketCommentAddedEventPayload struct {
	TicketID          string `json:"ticket_id"`
	DealID            string `json:"deal_id"`
	TenantID          string `json:"tenant_id"`
	CommentID         string `json:"comment_id"`
	AuthorID          string `json:"author_id"`
	AuthorType        string `json:"author_type"`
	CustomerAccountID string `json:"customer_account_id"`
	AssignedToID      string `json:"assigned_to_id"`
}

type TicketCommentAddedEvent struct {
	EventIDVal string                         `json:"event_id"`
	Data       TicketCommentAddedEventPayload `json:"payload"`
}

func (e TicketCommentAddedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e TicketCommentAddedEvent) Name() string { return "ticket.comment_added" }

func (e TicketCommentAddedEvent) Payload() interface{} { return e.Data }
