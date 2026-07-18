package services

import (
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// Deal and portal event contracts are kept together so publishers remain
// discoverable without coupling their schemas to service orchestration.

// Events

type DealCreatedEvent struct {
	DealID            string      `json:"deal_id"`
	TenantID          string      `json:"tenant_id"`
	PropertyID        string      `json:"property_id"`
	Status            deal.Status `json:"status"`
	CustomerAccountID string      `json:"customer_account_id"`
	BrokerID          string      `json:"broker_id"`
	Timestamp         time.Time   `json:"timestamp"`
}

func (e DealCreatedEvent) Name() string {
	return "deal.created"
}

func (e DealCreatedEvent) Payload() interface{} {
	return e
}

type DealConvertedEvent struct {
	DealID    string    `json:"deal_id"`
	BrokerID  string    `json:"broker_id"`
	Value     float64   `json:"value"`
	TenantID  string    `json:"tenant_id"`
	Timestamp time.Time `json:"timestamp"`
}

func (e DealConvertedEvent) Name() string {
	return "deal.converted"
}

func (e DealConvertedEvent) Payload() interface{} {
	return e
}

type DealStatusChangedEvent struct {
	DealID             string      `json:"deal_id"`
	TenantID           string      `json:"tenant_id"`
	PropertyID         string      `json:"property_id"`
	OldStatus          deal.Status `json:"old_status"`
	NewStatus          deal.Status `json:"new_status"`
	DealType           string      `json:"deal_type,omitempty"`
	CustomerAccountIDs []string    `json:"customer_account_ids,omitempty"`
	// ActorUserID is the user who triggered the transition. The Esteira's
	// realtime hook uses it to skip the "X moveu para Y" toast on the
	// originating browser (no self-notifications).
	ActorUserID string    `json:"actor_user_id,omitempty"`
	Timestamp   time.Time `json:"timestamp"`
}

func (e DealStatusChangedEvent) Name() string {
	return "deal.status_changed"
}

func (e DealStatusChangedEvent) Payload() interface{} {
	return e
}

type DealDeletedEvent struct {
	DealID    string    `json:"deal_id"`
	Timestamp time.Time `json:"timestamp"`
}

func (e DealDeletedEvent) Name() string {
	return "deal.deleted"
}

func (e DealDeletedEvent) Payload() interface{} {
	return e
}

func (e DealDeletedEvent) EventID() string {
	return ""
}

func (e DealStatusChangedEvent) EventID() string {
	return ""
}

func (e DealConvertedEvent) EventID() string {
	return ""
}

func (e DealCreatedEvent) EventID() string {
	return ""
}

// Portal client events

type ClientTicketCreatedEvent struct {
	TicketID          string    `json:"ticket_id"`
	DealID            string    `json:"deal_id"`
	TenantID          string    `json:"tenant_id"`
	PropertyID        string    `json:"property_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	Priority          string    `json:"priority"`
	Category          string    `json:"category"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientTicketCreatedEvent) Name() string         { return "client.ticket.created" }
func (e ClientTicketCreatedEvent) Payload() interface{} { return e }
func (e ClientTicketCreatedEvent) EventID() string      { return "" }

type ClientAppointmentRequestedEvent struct {
	AppointmentID     string    `json:"appointment_id"`
	DealID            string    `json:"deal_id"`
	TenantID          string    `json:"tenant_id"`
	Date              string    `json:"date"`
	PropertyID        string    `json:"property_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	BrokerID          string    `json:"broker_id"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientAppointmentRequestedEvent) Name() string         { return "client.appointment.requested" }
func (e ClientAppointmentRequestedEvent) Payload() interface{} { return e }
func (e ClientAppointmentRequestedEvent) EventID() string      { return "" }

type ClientDocumentUploadedEvent struct {
	DealID            string    `json:"deal_id"`
	ItemID            string    `json:"item_id"`
	FileName          string    `json:"file_name"`
	TenantID          string    `json:"tenant_id"`
	CustomerAccountID string    `json:"customer_account_id"`
	Timestamp         time.Time `json:"timestamp"`
}

func (e ClientDocumentUploadedEvent) Name() string         { return "client.document.uploaded" }
func (e ClientDocumentUploadedEvent) Payload() interface{} { return e }
func (e ClientDocumentUploadedEvent) EventID() string      { return "" }

// ClientInvitedEvent is published when a client is invited to the portal
type ClientInvitedEvent struct {
	Email      string `json:"email"`
	ClientName string `json:"name"`
	Phone      string `json:"phone"`
	AccountID  string `json:"account_id"`
	TenantID   string `json:"tenant_id"`
}

func (e ClientInvitedEvent) EventID() string {
	return fmt.Sprintf("%s-%s-%d", e.Name(), e.Email, time.Now().UnixNano())
}
func (e ClientInvitedEvent) Name() string         { return "auth.client.invited" }
func (e ClientInvitedEvent) Payload() interface{} { return e }
