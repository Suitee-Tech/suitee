package lead

import (
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
)

var validate = validator.New()

type LeadStatus string

const (
	LeadStatusNew         LeadStatus = "NEW"
	LeadStatusContacted   LeadStatus = "CONTACTED"
	LeadStatusQualified   LeadStatus = "QUALIFIED"
	LeadStatusProposal    LeadStatus = "PROPOSAL"
	LeadStatusNegotiation LeadStatus = "NEGOTIATION"
	LeadStatusConverted   LeadStatus = "CONVERTED"
	LeadStatusLost        LeadStatus = "LOST"
)

type LeadSource string

const (
	LeadSourceWebsite  LeadSource = "WEBSITE"
	LeadSourceReferral LeadSource = "REFERRAL"
	LeadSourceSocial   LeadSource = "SOCIAL"
	LeadSourceManual   LeadSource = "MANUAL"
	LeadSourceCampaign LeadSource = "CAMPAIGN"
	LeadSourceOther    LeadSource = "OTHER"
)

type AuthMetadata struct {
	AuthProvider string `json:"auth_provider,omitempty" bson:"auth_provider,omitempty"`
	AuthID       string `json:"auth_id,omitempty" bson:"auth_id,omitempty"`
	PasswordHash string `json:"password_hash,omitempty" bson:"password_hash,omitempty"`
}

type Lead struct {
	ID              string     `json:"id" bson:"_id" validate:"required"`
	Name            string     `json:"name" bson:"name" validate:"required"`
	Email           string     `json:"email" bson:"email" validate:"required,email"`
	Phone           string     `json:"phone" bson:"phone" validate:"required"`
	Avatar          string     `json:"avatar,omitempty" bson:"avatar,omitempty"`
	Source          LeadSource `json:"source" bson:"source" validate:"required"`
	Status          LeadStatus `json:"status" bson:"status" validate:"required"`
	CreatedAt       time.Time  `json:"created_at" bson:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at" bson:"updated_at"`
	LastInteraction *time.Time `json:"last_interaction,omitempty" bson:"last_interaction,omitempty"`

	TenantID string `json:"tenant_id" bson:"tenant_id" validate:"omitempty"`

	AuthMetadata `json:",inline" bson:",inline"`

	PropertyInterest *LeadProperty `json:"property_interest,omitempty" bson:"property_interest,omitempty"`
	PropertyIDs      []string      `json:"property_ids,omitempty" bson:"property_ids,omitempty"`
	AssignedBrokerID string        `json:"assigned_broker_id,omitempty" bson:"assigned_broker_id,omitempty"`
	History          []LeadHistory `json:"history,omitempty" bson:"history,omitempty"`
}

func (l *Lead) Validate() error {
	return validate.Struct(l)
}

func NewLead(name, email, phone string, source LeadSource, tenantID string) (*Lead, error) {
	now := time.Now()
	l := &Lead{
		ID:        uuid.New().String(),
		Name:      name,
		Email:     email,
		Phone:     phone,
		Source:    source,
		Status:    LeadStatusNew,
		CreatedAt: now,
		UpdatedAt: now,
		TenantID:  tenantID,
	}
	if err := l.Validate(); err != nil {
		return nil, err
	}
	return l, nil
}

// AddHistory adds a new history entry to the lead
func (l *Lead) AddHistory(action LeadAction, userID string, details string, oldStatus, newStatus *LeadStatus) {
	entry := LeadHistory{
		ID:             uuid.New().String(),
		LeadID:         l.ID,
		Action:         action,
		Timestamp:      time.Now(),
		UserID:         userID,
		Details:        details,
		PreviousStatus: oldStatus,
		NewStatus:      newStatus,
	}
	l.History = append(l.History, entry)
	l.UpdatedAt = time.Now()
}

// NewLeadWithOptionalTenant creates a new lead with optional tenant ID and other fields
func NewLeadWithOptionalTenant(name, email, phone string, avatar string, source LeadSource, status LeadStatus, propertyInterest *LeadProperty, assignedBrokerID string, tenantID string) (*Lead, error) {
	now := time.Now()

	if status == "" {
		status = LeadStatusNew
	}

	l := &Lead{
		ID:               uuid.New().String(),
		Name:             name,
		Email:            email,
		Phone:            phone,
		Avatar:           avatar,
		Source:           source,
		Status:           status,
		CreatedAt:        now,
		UpdatedAt:        now,
		PropertyInterest: propertyInterest,
		AssignedBrokerID: assignedBrokerID,
	}

	// Only set tenant ID if provided
	if tenantID != "" {
		l.TenantID = tenantID
	}

	if err := l.Validate(); err != nil {
		return nil, err
	}
	return l, nil
}
