package partnership

import (
	"time"
	"github.com/oginoino/toca/pkg/validation"
)

var validate = validation.New()

type PartnershipType string

const (
	PartnershipTypeFranchise PartnershipType = "franchise"
	PartnershipTypePartner   PartnershipType = "partner"
)

type PartnershipStatus string

const (
	PartnershipStatusActive   PartnershipStatus = "active"
	PartnershipStatusPending  PartnershipStatus = "pending"
	PartnershipStatusInactive PartnershipStatus = "inactive"
)

type FinancialConfig struct {
	RoyaltyPercentage      float64 `json:"royalty_percentage" bson:"royalty_percentage" validate:"gte=0,lte=100"`
	AdminFee               float64 `json:"admin_fee" bson:"admin_fee" validate:"gte=0"`
	CommissionSplit        string  `json:"commission_split" bson:"commission_split" validate:"required"` // e.g. "50/50"
	TransactionFee         float64 `json:"transaction_fee" bson:"transaction_fee" validate:"gte=0"`
}

type PermissionScope string

const (
	PermissionScopeSharedPortfolio PermissionScope = "shared_portfolio"
	PermissionScopeLeads           PermissionScope = "leads"
)

type AccessLevel string

const (
	AccessLevelView   AccessLevel = "view"
	AccessLevelCreate AccessLevel = "create"
	AccessLevelEdit   AccessLevel = "edit"
	AccessLevelDelete AccessLevel = "delete"
)

type Permission struct {
	Scope       PermissionScope `json:"scope" bson:"scope" validate:"required"`
	AccessLevel AccessLevel     `json:"access_level" bson:"access_level" validate:"required"`
}

type AuditLog struct {
	Action    string    `json:"action" bson:"action"`
	UserID    string    `json:"user_id" bson:"user_id"`
	Timestamp time.Time `json:"timestamp" bson:"timestamp"`
	Details   string    `json:"details,omitempty" bson:"details,omitempty"`
}

type Partnership struct {
	ID              string             `json:"id" bson:"_id,omitempty"`
	RequesterID     string             `json:"requester_id" bson:"requester_id" validate:"required"` // Franchisor or Initiator
	TargetID        string             `json:"target_id" bson:"target_id" validate:"required"`       // Franchisee or Partner
	Type            PartnershipType    `json:"type" bson:"type" validate:"required"`
	Status          PartnershipStatus  `json:"status" bson:"status" validate:"required"`
	FinancialConfig FinancialConfig    `json:"financial_config" bson:"financial_config"`
	Permissions     []Permission       `json:"permissions" bson:"permissions"`
	AuditLogs       []AuditLog         `json:"audit_logs,omitempty" bson:"audit_logs,omitempty"`
	CreatedAt       time.Time          `json:"created_at" bson:"created_at"`
	UpdatedAt       time.Time          `json:"updated_at" bson:"updated_at"`
}

func (p *Partnership) Validate() error {
	return validate.Struct(p)
}
