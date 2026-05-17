package lead

import (
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/validation"
)

var validate = validation.New()

type LeadStatus string

const (
	LeadStatusNew               LeadStatus = "NEW"
	LeadStatusPendingAcceptance LeadStatus = "PENDING_ACCEPTANCE"
	LeadStatusContacted         LeadStatus = "CONTACTED"
	LeadStatusQualified         LeadStatus = "QUALIFIED"
	LeadStatusVisitScheduled    LeadStatus = "VISIT_SCHEDULED"
	LeadStatusProposal          LeadStatus = "PROPOSAL"
	LeadStatusNegotiation       LeadStatus = "NEGOTIATION"
	LeadStatusConverted         LeadStatus = "CONVERTED"
	LeadStatusLost              LeadStatus = "LOST"
)

type LeadSource string

const (
	LeadSourceWebsite  LeadSource = "WEBSITE"
	LeadSourceReferral LeadSource = "REFERRAL"
	LeadSourceSocial   LeadSource = "SOCIAL"
	LeadSourceManual   LeadSource = "MANUAL"
	LeadSourceCampaign LeadSource = "CAMPAIGN"
	LeadSourceOther    LeadSource = "OTHER"
	// Portal sources — leads captured from real estate portals
	LeadSourceZAP      LeadSource = "ZAP_IMOVEIS"
	LeadSourceOLX      LeadSource = "OLX_GRUPO_ZAP"
	LeadSourceVivaReal LeadSource = "VIVAREAL"
)

type AuthMetadata struct {
	AuthProvider string `bson:"auth_provider,omitempty"`
	AuthID       string `bson:"auth_id,omitempty"`
	PasswordHash string `bson:"password_hash,omitempty"`
}

// ClientRole represents the role of a lead/client in the real estate process.
type ClientRole string

const (
	ClientRoleOwner     ClientRole = "owner"     // Proprietário (owner of a property)
	ClientRoleBuyer     ClientRole = "buyer"     // Comprador
	ClientRoleTenant    ClientRole = "tenant"    // Inquilino
	ClientRoleGuarantor ClientRole = "guarantor" // Fiador
)

type Lead struct {
	ID              string     `bson:"_id" validate:"required"`
	DisplayID       string     `bson:"display_id,omitempty"`
	Name            string     `bson:"name" validate:"required" pii:"name"`
	Email           string     `bson:"email" validate:"required,email" pii:"email"`
	Phone           string     `bson:"phone" validate:"required" pii:"phone"`
	Avatar          string     `bson:"avatar,omitempty"`
	Source          LeadSource `bson:"source" validate:"required"`
	Status          LeadStatus `bson:"status" validate:"required"`
	CreatedAt       time.Time  `bson:"created_at"`
	UpdatedAt       time.Time  `bson:"updated_at"`
	UpdatedSeq      int64      `bson:"updated_seq,omitempty"`
	LastInteraction *time.Time `bson:"last_interaction,omitempty"`

	TenantID string `bson:"tenant_id" validate:"omitempty"`

	AuthMetadata `bson:",inline"`

	PropertyInterest *LeadProperty `bson:"property_interest,omitempty"`
	PropertyIDs      []string      `bson:"property_ids,omitempty"`
	AssignedBrokerID string        `bson:"assigned_broker_id"`
	History          []LeadHistory `bson:"history,omitempty"`

	// Client segmentation — set when lead is converted to a client
	// A lead keeps the same ID throughout its lifecycle (lead → client)
	IsClient bool       `bson:"is_client,omitempty"`
	Role     ClientRole `bson:"role,omitempty"` // owner, buyer, tenant, guarantor

	// Captação lead fields — set when this lead represents an owner from property acquisition
	CaptacaoPropertyID string `bson:"captacao_property_id,omitempty"` // property being registered
	OwnerLeadID        string `bson:"owner_lead_id,omitempty"`        // owner lead linked at captação

	// ContractID is set when the lead is converted to a client via a signed contract
	ContractID string `bson:"contract_id,omitempty"`

	// AccountID links to the unified auth account for client portal access
	AccountID string `bson:"account_id,omitempty"`

	// SLA retries por tier_id (controla redirecionamentos automáticos)
	SLARetries map[string]int `bson:"sla_retries,omitempty"`

	// SLA and Routing fields
	AssignedAt      time.Time `bson:"assigned_at,omitempty"`
	ExpiresAt       time.Time `bson:"expires_at,omitempty"`
	RouletteRetries int       `bson:"roulette_retries,omitempty"`
	EscalationLevel int       `bson:"escalation_level,omitempty"`

	Qualification map[string]interface{} `bson:"qualification,omitempty"`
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

// ConvertToClient promotes a lead to a client, preserving its unique ID and history.
func (l *Lead) ConvertToClient(role ClientRole, contractID string) {
	l.IsClient = true
	l.Role = role
	if contractID != "" {
		l.ContractID = contractID
	}
	l.Status = LeadStatusConverted
	l.UpdatedAt = time.Now()
}

// NewLeadWithOptionalTenant creates a new lead with optional tenant ID and other fields
func NewLeadWithOptionalTenant(name, email, phone string, avatar string, source LeadSource, status LeadStatus, propertyInterest *LeadProperty, assignedBrokerID string, tenantID string) (*Lead, error) {
	now := time.Now()

	if status == "" {
		status = LeadStatusNew
	}
	status = LeadStatus(strings.ToUpper(string(status)))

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
