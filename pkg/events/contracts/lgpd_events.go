package contracts

import "github.com/google/uuid"

// LGPDAccountAnonymizationRequestedEvent notifies domain services to anonymize
// user-linked PII asynchronously when DELETE /lgpd/me/account runs in toca-auth.
type LGPDAccountAnonymizationRequestedEventPayload struct {
	AccountID string `json:"account_id"`
	Email     string `json:"email,omitempty"`
	Timestamp string `json:"timestamp"`
}

type LGPDAccountAnonymizationRequestedEvent struct {
	EventIDVal string                                        `json:"event_id"`
	Data       LGPDAccountAnonymizationRequestedEventPayload `json:"payload"`
}

func (e LGPDAccountAnonymizationRequestedEvent) EventID() string {
	if e.EventIDVal == "" {
		return uuid.New().String()
	}
	return e.EventIDVal
}

func (e LGPDAccountAnonymizationRequestedEvent) Name() string {
	return "lgpd.account_anonymization_requested"
}

func (e LGPDAccountAnonymizationRequestedEvent) Payload() interface{} {
	return e.Data
}
