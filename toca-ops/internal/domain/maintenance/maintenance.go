package maintenance

import (
	"time"

	"github.com/google/uuid"
)

const (
	StatusEmAnalise   = "Em Análise"
	StatusEmAndamento = "Em Andamento"
	StatusConcluido   = "Concluído"
	StatusCancelado   = "Cancelado"
)

type MaintenanceTicket struct {
	ID         string `json:"id" bson:"_id"`
	TenantID   string `json:"tenant_id" bson:"tenant_id"`
	Type       string `json:"type" bson:"type"`
	TicketType string `json:"ticket_type" bson:"ticket_type"` // e.g., "inspection" | "customer_request"
	Category   string `json:"category" bson:"category"`
	PropertyID string `json:"property_id" bson:"property_id"`
	ContractID string `json:"contract_id" bson:"contract_id"`
	// RentalID links the ticket to the consolidated Rental aggregate when the
	// underlying contract is a locação. Lets us answer "all tickets of this
	// rental" + drives the financial event handler that auto-charges the
	// owner/tenant for maintenance costs (Phase 3, item 2).
	RentalID string `json:"rental_id,omitempty" bson:"rental_id,omitempty"`
	// RequesterLeadID is the lead.id that opened the ticket (typically the
	// tenant lead, but can also be the owner). Stored separately from the
	// human-readable `Requester` field so we can group tickets per lead and
	// gate portal access by JWT-resolved lead.
	RequesterLeadID string     `json:"requester_lead_id,omitempty" bson:"requester_lead_id,omitempty"`
	PropertyTitle   string     `json:"property_title" bson:"property_title"`
	Requester       string     `json:"requester" bson:"requester"`
	Profile         string     `json:"profile" bson:"profile"`
	Status          string     `json:"status" bson:"status"`
	Priority        string     `json:"priority" bson:"priority"`
	Description     string     `json:"description" bson:"description"`
	Attachments     []string   `json:"attachments,omitempty" bson:"attachments,omitempty"`
	AssignedTo      string     `json:"assigned_to" bson:"assigned_to"`
	EstimatedCost   float64    `json:"estimated_cost" bson:"estimated_cost"`
	ActualCost      float64    `json:"actual_cost" bson:"actual_cost"`
	// PayerRole declares who absorbs the cost downstream. Empty when the
	// operator hasn't decided yet — toca-financial subscribers skip charge
	// creation in that case. Accepted values: "tenant", "owner", "shared".
	PayerRole       string     `json:"payer_role,omitempty" bson:"payer_role,omitempty"`
	CompletedAt     *time.Time `json:"completed_at,omitempty" bson:"completed_at,omitempty"`
	CreatedAt       time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at" bson:"updated_at"`
}

func New(ticketType, category, propertyID, contractID, propertyTitle, requester, profile, priority, description, tenantID string) *MaintenanceTicket {
	now := time.Now()
	return &MaintenanceTicket{
		ID:            uuid.New().String(),
		TenantID:      tenantID,
		Type:          ticketType,
		Category:      category,
		PropertyID:    propertyID,
		ContractID:    contractID,
		PropertyTitle: propertyTitle,
		Requester:     requester,
		Profile:       profile,
		Status:        StatusEmAnalise,
		Priority:      priority,
		Description:   description,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
}

// NewWithRefs is like New but also populates the rental + requester-lead
// linkage. Use this constructor when the caller has the ids available
// (e.g. portal endpoints can derive RequesterLeadID from the JWT). The
// legacy New stays for callers that only know property+contract.
func NewWithRefs(ticketType, category, propertyID, contractID, rentalID, requesterLeadID, propertyTitle, requester, profile, priority, description, tenantID string) *MaintenanceTicket {
	t := New(ticketType, category, propertyID, contractID, propertyTitle, requester, profile, priority, description, tenantID)
	t.RentalID = rentalID
	t.RequesterLeadID = requesterLeadID
	return t
}
