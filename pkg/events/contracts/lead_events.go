package contracts

import "github.com/google/uuid"

type LeadConvertedEventPayload struct {
	LeadID   string `json:"lead_id"`
	TenantID string `json:"tenant_id"`
	Role     string `json:"role"`
}

type LeadConvertedEvent struct {
	EventIDVal string                    `json:"event_id"`
	Data       LeadConvertedEventPayload `json:"payload"`
}

func (e LeadConvertedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e LeadConvertedEvent) Name() string {
	return "lead.converted"
}

func (e LeadConvertedEvent) Payload() interface{} {
	return e.Data
}
