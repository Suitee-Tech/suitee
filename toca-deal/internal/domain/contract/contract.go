package contract

import (
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusDraft            Status = "DRAFT"
	StatusPending          Status = "PENDING_SIGNATURE"
	StatusPartiallySigned  Status = "PARTIALLY_SIGNED"
	StatusSigned           Status = "SIGNED"
	StatusActive           Status = "ACTIVE"
	StatusExpired          Status = "EXPIRED"
	StatusTerminated       Status = "TERMINATED"
)

// SignatoryStatus mirrors toca-signature/internal/domain/envelope.SignerStatus.
// Kept as a string-only enum here so toca-deal stays a pure consumer of the
// signature service's source of truth — no transitions implemented locally.
type SignatoryStatus string

const (
	SignatoryStatusPending SignatoryStatus = "PENDING"
	SignatoryStatusViewed  SignatoryStatus = "VIEWED"
	SignatoryStatusSigned  SignatoryStatus = "SIGNED"
	SignatoryStatusRefused SignatoryStatus = "REFUSED"
)

type ContractType string

const (
	TypeVenda   ContractType = "venda"
	TypeLocacao ContractType = "locacao"
)

const DefaultLeaseTermMonths = 30

type SignatoryRole string

const (
	RoleInquilino    SignatoryRole = "inquilino"
	RoleProprietario SignatoryRole = "proprietario"
	RoleFiador       SignatoryRole = "fiador"
	RoleLocador      SignatoryRole = "locador"
	RoleLocatario    SignatoryRole = "locatario"

	RoleComprador SignatoryRole = "comprador"
	RoleVendedor  SignatoryRole = "vendedor"
	RoleAvalista  SignatoryRole = "avalista"

	RoleTestemunha SignatoryRole = "testemunha"
)

type Contract struct {
	ID          string      `json:"id" bson:"_id"`
	DisplayID   string      `json:"display_id,omitempty" bson:"display_id,omitempty"`
	DealID      string      `json:"deal_id,omitempty" bson:"deal_id,omitempty"`
	Status      Status      `json:"status" bson:"status"`
	Content     string      `json:"content,omitempty" bson:"content,omitempty"` // Could be HTML or S3 URL
	Signatories []Signatory `json:"signatories" bson:"signatories"`
	StartDate   time.Time   `json:"start_date" bson:"start_date"`
	EndDate     *time.Time  `json:"end_date,omitempty" bson:"end_date,omitempty"`

	// CRM contract fields
	Type           ContractType `json:"type,omitempty" bson:"type,omitempty"`
	PropertyID     string       `json:"property_id,omitempty" bson:"property_id,omitempty"`
	PropertyTitle  string       `json:"property_title,omitempty" bson:"property_title,omitempty"`
	Client         string       `json:"client,omitempty" bson:"client,omitempty"`
	Value          float64      `json:"value,omitempty" bson:"value,omitempty"`
	CommissionPct  float64      `json:"commission_pct,omitempty" bson:"commission_pct,omitempty"`
	// Per-contract financial rules. When set, override the global delinquency
	// defaults (2% multa / 1% juros mês) so the admin UI can tune them per
	// contract. Stored on the contract itself rather than on a separate config
	// so they survive renewals/re-signatures of the same lease.
	LateFeePct         float64 `json:"late_fee_pct,omitempty" bson:"late_fee_pct,omitempty"`
	MonthlyInterestPct float64 `json:"monthly_interest_pct,omitempty" bson:"monthly_interest_pct,omitempty"`
	AdjustIndex        string  `json:"adjust_index,omitempty" bson:"adjust_index,omitempty"`
	AutoAdjust         bool    `json:"auto_adjust" bson:"auto_adjust"`
	NextAdjustment     string  `json:"next_adjustment,omitempty" bson:"next_adjustment,omitempty"`

	// External signature integration (Clicksign today; provider-agnostic).
	// Populated when SendForSignature is called; cleared after a successful
	// cancel/refusal so the contract is editable again.
	ExternalEnvelopeID string     `json:"external_envelope_id,omitempty" bson:"external_envelope_id,omitempty"`
	SignatureProvider  string     `json:"signature_provider,omitempty" bson:"signature_provider,omitempty"` // e.g. "clicksign"
	SentForSignatureAt *time.Time `json:"sent_for_signature_at,omitempty" bson:"sent_for_signature_at,omitempty"`
	// SignatureLockedAt blocks edits while an envelope is in flight. Cleared
	// when the envelope is canceled or refused. SIGNED contracts stay locked
	// permanently — that's intentional, you can't edit a signed contract.
	SignatureLockedAt *time.Time `json:"signature_locked_at,omitempty" bson:"signature_locked_at,omitempty"`
	// SignedDocumentURL is the URL of the final signed PDF, populated by
	// MarkSignedExternally from the SignatureEnvelopeFinishedEvent.
	SignedDocumentURL string `json:"signed_document_url,omitempty" bson:"signed_document_url,omitempty"`

	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`
	TenantID  string    `json:"tenant_id" bson:"tenant_id"`
}

type CreateContractRequest struct {
	DealID      string      `json:"deal_id"`
	Content     string      `json:"content"`
	Signatories []Signatory `json:"signatories"`
	StartDate   time.Time   `json:"start_date"`
	EndDate     *time.Time  `json:"end_date"`
	Status      Status      `json:"status"`

	// CRM fields
	Type           ContractType `json:"type"`
	PropertyID     string       `json:"property_id"`
	PropertyTitle  string       `json:"property_title"`
	Client         string       `json:"client"`
	Value          float64      `json:"value"`
	CommissionPct      float64 `json:"commission_pct"`
	LateFeePct         float64 `json:"late_fee_pct"`
	MonthlyInterestPct float64 `json:"monthly_interest_pct"`
	AdjustIndex        string  `json:"adjust_index"`
	AutoAdjust         bool    `json:"auto_adjust"`
	NextAdjustment     string  `json:"next_adjustment"`
}

type Signatory struct {
	ID        string          `json:"id" bson:"_id"`
	Name      string          `json:"name" bson:"name"`
	Email     string          `json:"email" bson:"email"`
	Role      SignatoryRole   `json:"role" bson:"role"`                                       // Buyer, Seller, Witness
	Status    SignatoryStatus `json:"status,omitempty" bson:"status,omitempty"`               // Mirrors envelope SignerStatus — written by signature_subscribers
	ViewedAt  *time.Time      `json:"viewed_at,omitempty" bson:"viewed_at,omitempty"`         // First time the signer opened the signing link
	SignedAt  *time.Time      `json:"signed_at,omitempty" bson:"signed_at,omitempty"`
	Signature string          `json:"signature,omitempty" bson:"signature,omitempty"` // Digital signature hash

	// Optional contact + identification used by the signature provider
	// (Clicksign requires CPF for some auth methods like icp_brasil/biometric).
	PhoneNumber   string `json:"phone_number,omitempty" bson:"phone_number,omitempty"`
	Documentation string `json:"documentation,omitempty" bson:"documentation,omitempty"` // CPF/CNPJ
	Birthday      string `json:"birthday,omitempty" bson:"birthday,omitempty"`           // YYYY-MM-DD

	// External signature integration. Populated by EnvelopeService.CreateForContract
	// (via the Clicksign client) and updated by MarkSignerSignedExternally.
	ClicksignSignerKey string   `json:"clicksign_signer_key,omitempty" bson:"clicksign_signer_key,omitempty"`
	AuthMethods        []string `json:"auth_methods,omitempty" bson:"auth_methods,omitempty"` // selected by the operator
	EvidenceURL        string   `json:"evidence_url,omitempty" bson:"evidence_url,omitempty"`

	// Group is the default Clicksign signing-order group for this signer.
	// 0 / unset keeps the legacy behavior (every signer notified together
	// on envelope activation). Per-envelope overrides at create time take
	// precedence — this is just the contract-level default.
	Group int `json:"group,omitempty" bson:"group,omitempty"`
}

// ValidateSignatories checks if the provided signatories have valid roles for the given contract type.
func ValidateSignatories(contractType ContractType, signatories []Signatory) error {
	for _, sig := range signatories {
		switch contractType {
		case TypeVenda:
			switch sig.Role {
			case RoleComprador, RoleVendedor, RoleAvalista, RoleTestemunha, RoleProprietario:
				// Valid
			default:
				return fmt.Errorf("invalid signatory role '%s' for sale contract", sig.Role)
			}
		case TypeLocacao:
			switch sig.Role {
			case RoleInquilino, RoleProprietario, RoleFiador, RoleTestemunha, RoleLocador, RoleLocatario:
				// Valid
			default:
				return fmt.Errorf("invalid signatory role '%s' for rental contract", sig.Role)
			}
		}
	}
	return nil
}

func CalculateDefaultEndDate(startDate time.Time) *time.Time {
	d := startDate.AddDate(0, DefaultLeaseTermMonths, 0)
	return &d
}

func New(dealID string, content string, signatories []Signatory, startDate time.Time, endDate *time.Time, tenantID string, contractType ContractType) (*Contract, error) {
	now := time.Now()
	if signatories == nil {
		signatories = []Signatory{}
	}

	if contractType == TypeLocacao && endDate == nil {
		endDate = CalculateDefaultEndDate(startDate)
	}
	if endDate != nil && endDate.Before(startDate) {
		return nil, errors.New("end_date must be >= start_date")
	}

	return &Contract{
		ID:          uuid.New().String(),
		DealID:      dealID,
		Status:      StatusDraft,
		Content:     content,
		Signatories: signatories,
		StartDate:   startDate,
		EndDate:     endDate,
		Type:        contractType,
		CreatedAt:   now,
		UpdatedAt:   now,
		TenantID:    tenantID,
	}, nil
}
