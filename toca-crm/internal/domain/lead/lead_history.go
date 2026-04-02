package lead

import "time"

type LeadAction string

const (
	LeadActionCreated         LeadAction = "CREATED"
	LeadActionAssigned        LeadAction = "ASSIGNED"
	LeadActionStatusChanged   LeadAction = "STATUS_CHANGED"
	LeadActionContactAttempt  LeadAction = "CONTACT_ATTEMPT"
	LeadActionContacted       LeadAction = "CONTACTED"
	LeadActionProposalSent    LeadAction = "PROPOSAL_SENT"
	LeadActionProposalAccepted LeadAction = "PROPOSAL_ACCEPTED"
	LeadActionProposalRejected LeadAction = "PROPOSAL_REJECTED"
	LeadActionLost            LeadAction = "LOST"
	LeadActionConverted       LeadAction = "CONVERTED"
	LeadActionNote            LeadAction = "NOTE"
)

type LeadHistory struct {
	ID        string     `json:"id" bson:"_id" validate:"required,uuid"`
	LeadID    string     `json:"lead_id" bson:"lead_id" validate:"required,uuid"`
	Action    LeadAction `json:"action" bson:"action" validate:"required"`
	Timestamp time.Time  `json:"timestamp" bson:"timestamp" validate:"required"`
	
	PreviousStatus *LeadStatus `json:"previous_status,omitempty" bson:"previous_status,omitempty"`
	NewStatus      *LeadStatus `json:"new_status,omitempty" bson:"new_status,omitempty"`
	
	Details string `json:"details,omitempty" bson:"details,omitempty"`
	UserID  string `json:"user_id,omitempty" bson:"user_id,omitempty" validate:"omitempty,uuid"`
}
