package contracts

import "github.com/google/uuid"

type AppointmentUpdatedEventPayload struct {
	AppointmentID     string `json:"appointment_id"`
	DealID            string `json:"deal_id"`
	TenantID          string `json:"tenant_id"`
	Status            string `json:"status"`
	Date              string `json:"date"`
	Time              string `json:"time,omitempty"`
	EndTime           string `json:"end_time,omitempty"`
	LeadID            string `json:"lead_id,omitempty"`
	CustomerAccountID string `json:"customer_account_id"`
}

type AppointmentUpdatedEvent struct {
	EventIDVal string                         `json:"event_id"`
	Data       AppointmentUpdatedEventPayload `json:"payload"`
}

func (e AppointmentUpdatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e AppointmentUpdatedEvent) Name() string { return "appointment.updated" }

func (e AppointmentUpdatedEvent) Payload() interface{} { return e.Data }

type AppointmentCancelledEventPayload struct {
	AppointmentID     string `json:"appointment_id"`
	DealID            string `json:"deal_id"`
	TenantID          string `json:"tenant_id"`
	Reason            string `json:"reason"`
	CustomerAccountID string `json:"customer_account_id"`
}

type AppointmentCancelledEvent struct {
	EventIDVal string                           `json:"event_id"`
	Data       AppointmentCancelledEventPayload `json:"payload"`
}

func (e AppointmentCancelledEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e AppointmentCancelledEvent) Name() string { return "appointment.cancelled" }

func (e AppointmentCancelledEvent) Payload() interface{} { return e.Data }
