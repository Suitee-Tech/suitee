package contracts

import "github.com/google/uuid"

// CompanyCreatedEventPayload carries the minimum owner profile required by
// downstream services (such as toca-crm) to bootstrap tenant defaults like the
// owner's broker record without waiting for a frontend side effect.
type CompanyCreatedEventPayload struct {
	CompanyID   string `json:"company_id"`
	OwnerID     string `json:"owner_id"`
	OwnerName   string `json:"owner_name,omitempty"`
	OwnerEmail  string `json:"owner_email,omitempty"`
	OwnerPhone  string `json:"owner_phone,omitempty"`
	OwnerAvatar string `json:"owner_avatar,omitempty"`
	Timestamp   string `json:"timestamp"`
}

// CompanyCreatedEvent fires after a company account and its owner membership
// are persisted in toca-auth.
type CompanyCreatedEvent struct {
	EventIDVal string                     `json:"event_id"`
	Data       CompanyCreatedEventPayload `json:"payload"`
}

func (e CompanyCreatedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e CompanyCreatedEvent) Name() string         { return "company.created" }
func (e CompanyCreatedEvent) Payload() interface{} { return e.Data }
