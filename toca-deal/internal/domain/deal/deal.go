package deal

import (
	"fmt"
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
)

var validate = validator.New()

type Status string

const (
	StatusNegotiation Status = "NEGOTIATION"
	StatusProposal    Status = "PROPOSAL"
	StatusAnalysis    Status = "ANALYSIS"
	StatusContract    Status = "CONTRACT"
	StatusConverted   Status = "CONVERTED"
	StatusCancelled   Status = "CANCELLED"
)

type Type string

const (
	TypeSale Type = "SALE"
	TypeRent Type = "RENT"
)

// BrokerParticipationRole defines the role of a broker in a deal
type BrokerParticipationRole string

const (
	BrokerRoleCaptador   BrokerParticipationRole = "captador"   // property capture broker
	BrokerRoleVisitador  BrokerParticipationRole = "visitador"  // visit broker
	BrokerRoleFechamento BrokerParticipationRole = "fechamento" // deal closing broker
)

// BrokerParticipation tracks a broker's role in a deal for history and commission purposes
type BrokerParticipation struct {
	BrokerID   string                  `json:"broker_id" bson:"broker_id"`
	Role       BrokerParticipationRole `json:"role" bson:"role"`
	Commission float64                 `json:"commission,omitempty" bson:"commission,omitempty"` // commission amount
	Percentage float64                 `json:"percentage,omitempty" bson:"percentage,omitempty"` // commission split %
}

type Deal struct {
	ID        string `json:"id" bson:"_id"`
	DisplayID string `json:"display_id,omitempty" bson:"display_id,omitempty"`
	Type      Type   `json:"type" bson:"type" validate:"required"`
	Status    Status `json:"status" bson:"status" validate:"required"`

	PropertyID string `json:"property_id" bson:"property_id" validate:"required"`
	OwnerID    string `json:"owner_id" bson:"owner_id" validate:"required"`
	CustomerID string `json:"customer_id" bson:"customer_id" validate:"required"` // Buyer or Tenant (Lead/Client ID)
	LeadID     string `json:"lead_id,omitempty" bson:"lead_id,omitempty"`         // Explicit lead reference (same as CustomerID when customer is a lead)
	BrokerID   string `json:"broker_id" bson:"broker_id" validate:"required"`     // Primary responsible broker

	Value      float64 `json:"value" bson:"value" validate:"gt=0"`
	Commission float64 `json:"commission" bson:"commission"`

	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`

	TenantID string `json:"tenant_id" bson:"tenant_id" validate:"required"`

	// BrokerParticipations tracks all brokers involved (captador, visitador, fechamento)
	// for history and commission split purposes
	BrokerParticipations []BrokerParticipation `json:"broker_participations,omitempty" bson:"broker_participations,omitempty"`

	Documents    []Document      `json:"documents,omitempty" bson:"documents,omitempty"`
	History      []History       `json:"history,omitempty" bson:"history,omitempty"`
	Proposals    []Proposal      `json:"proposals,omitempty" bson:"proposals,omitempty"`
	DueDiligence *DueDiligence   `json:"due_diligence,omitempty" bson:"due_diligence,omitempty"`
	Signers      []Signer        `json:"signers,omitempty" bson:"signers,omitempty"`
	Checklist    []ChecklistItem `json:"checklist,omitempty" bson:"checklist,omitempty"`
	Favorites    []Favorite      `json:"favorites,omitempty" bson:"favorites,omitempty"`
}

type Favorite struct {
	PropertyID string    `json:"property_id" bson:"property_id"`
	AccountID  string    `json:"account_id" bson:"account_id"`
	CreatedAt  time.Time `json:"created_at" bson:"created_at"`
}

type DocumentType string

const (
	DocumentTypeIdentity       DocumentType = "IDENTITY"        // RG, CPF
	DocumentTypeIncome         DocumentType = "INCOME"          // Comprovante de Renda
	DocumentTypeResidence      DocumentType = "RESIDENCE"       // Comprovante de Residência
	DocumentTypeProperty       DocumentType = "PROPERTY"        // Matrícula, IPTU
	DocumentTypeContract       DocumentType = "CONTRACT"        // Minuta do Contrato
	DocumentTypeSignedContract DocumentType = "SIGNED_CONTRACT" // Contrato Assinado
	DocumentTypeOther          DocumentType = "OTHER"
)

type DocumentStatus string

const (
	DocumentStatusPending  DocumentStatus = "PENDING"
	DocumentStatusUploaded DocumentStatus = "UPLOADED"
	DocumentStatusApproved DocumentStatus = "APPROVED"
	DocumentStatusRejected DocumentStatus = "REJECTED"
)

type ProposalStatus string

const (
	ProposalStatusDraft    ProposalStatus = "DRAFT"
	ProposalStatusSent     ProposalStatus = "SENT"
	ProposalStatusAccepted ProposalStatus = "ACCEPTED"
	ProposalStatusRejected ProposalStatus = "REJECTED"
	ProposalStatusCounter  ProposalStatus = "COUNTER_OFFER"
)

type Proposal struct {
	ID            string         `json:"id" bson:"_id"`
	Value         float64        `json:"value" bson:"value"`
	CounterValue  *float64       `json:"counter_value,omitempty" bson:"counter_value,omitempty"`
	PaymentMethod string         `json:"payment_method" bson:"payment_method"`
	Installments  int            `json:"installments,omitempty" bson:"installments,omitempty"`
	DownPayment   float64        `json:"down_payment,omitempty" bson:"down_payment,omitempty"`
	Status        ProposalStatus `json:"status" bson:"status"`
	CreatedAt     time.Time      `json:"created_at" bson:"created_at"`
	CreatedBy     string         `json:"created_by" bson:"created_by"`
	Notes         string         `json:"notes,omitempty" bson:"notes,omitempty"`
}

type DueDiligence struct {
	ScoreSerasa  *int      `json:"score_serasa,omitempty" bson:"score_serasa,omitempty"`
	CNDStatus    string    `json:"cnd_status" bson:"cnd_status"` // "PENDING", "CLEAN", "RESTRICTED"
	LegalOpinion string    `json:"legal_opinion,omitempty" bson:"legal_opinion,omitempty"`
	Status       string    `json:"status" bson:"status"` // "PENDING", "APPROVED", "REJECTED"
	UpdatedAt    time.Time `json:"updated_at" bson:"updated_at"`
}

// SignatoryRole defines the role of a signer in a deal/contract
type SignatoryRole string

const (
	SignatoryRoleInquilino    SignatoryRole = "inquilino"
	SignatoryRoleProprietario SignatoryRole = "proprietario"
	SignatoryRoleFiador       SignatoryRole = "fiador"
	SignatoryRoleLocador      SignatoryRole = "locador"
	SignatoryRoleLocatario    SignatoryRole = "locatario"
	SignatoryRoleComprador    SignatoryRole = "comprador"
	SignatoryRoleVendedor     SignatoryRole = "vendedor"
	SignatoryRoleAvalista     SignatoryRole = "avalista"
	SignatoryRoleTestemunha   SignatoryRole = "testemunha"
)

type SignerStatus string

const (
	SignerStatusPending  SignerStatus = "PENDING"
	SignerStatusSigned   SignerStatus = "SIGNED"
	SignerStatusRejected SignerStatus = "REJECTED"
)

type Signer struct {
	ID           string        `json:"id" bson:"_id"`
	Name         string        `json:"name" bson:"name"`
	Email        string        `json:"email" bson:"email"`
	Role         SignatoryRole `json:"role" bson:"role"`
	Status       SignerStatus  `json:"status" bson:"status"`
	SignedAt     *time.Time    `json:"signed_at,omitempty" bson:"signed_at,omitempty"`
	SignatureURL string        `json:"signature_url,omitempty" bson:"signature_url,omitempty"`
	AccountID    string        `json:"account_id,omitempty" bson:"account_id,omitempty"`
}

type Document struct {
	ID          string         `json:"id" bson:"_id"`
	DealID      string         `json:"deal_id" bson:"deal_id"`
	Type        DocumentType   `json:"type" bson:"type"`
	Description string         `json:"description" bson:"description"`
	URL         string         `json:"url,omitempty" bson:"url,omitempty"`
	Status      DocumentStatus `json:"status" bson:"status"`
	UploadedBy  string         `json:"uploaded_by,omitempty" bson:"uploaded_by,omitempty"`
	UploadedAt  *time.Time     `json:"uploaded_at,omitempty" bson:"uploaded_at,omitempty"`
}

type History struct {
	ID        string    `json:"id" bson:"_id"`
	DealID    string    `json:"deal_id" bson:"deal_id"`
	Status    Status    `json:"status" bson:"status"`
	Timestamp time.Time `json:"timestamp" bson:"timestamp"`
	UserID    string    `json:"user_id" bson:"user_id"`
	Notes     string    `json:"notes,omitempty" bson:"notes,omitempty"`
}

func New(dealType Type, propertyID, ownerID, customerID, brokerID string, value float64, tenantID string) (*Deal, error) {
	now := time.Now()
	d := &Deal{
		ID:         uuid.New().String(),
		Type:       dealType,
		Status:     StatusNegotiation,
		PropertyID: propertyID,
		OwnerID:    ownerID,
		CustomerID: customerID,
		LeadID:     customerID, // lead and customer start as the same entity
		BrokerID:   brokerID,
		Value:      value,
		CreatedAt:  now,
		UpdatedAt:  now,
		TenantID:   tenantID,
	}

	if err := validate.Struct(d); err != nil {
		return nil, err
	}

	// Add initial history
	d.AddHistory(StatusNegotiation, brokerID, "Deal created")

	return d, nil
}

func (d *Deal) RemoveSigner(signerID string) {
	var updated []Signer
	for _, s := range d.Signers {
		if s.ID != signerID {
			updated = append(updated, s)
		}
	}
	d.Signers = updated
	d.UpdatedAt = time.Now()
}

// AddBrokerParticipation adds a broker with a specific role to the deal (idempotent by broker+role).
func (d *Deal) AddBrokerParticipation(brokerID string, role BrokerParticipationRole, commission, percentage float64) {	for _, bp := range d.BrokerParticipations {
		if bp.BrokerID == brokerID && bp.Role == role {
			return // already registered
		}
	}
	d.BrokerParticipations = append(d.BrokerParticipations, BrokerParticipation{
		BrokerID:   brokerID,
		Role:       role,
		Commission: commission,
		Percentage: percentage,
	})
	d.UpdatedAt = time.Now()
}

func (d *Deal) AddDocument(docType DocumentType, description string) {
	doc := Document{
		ID:          uuid.New().String(),
		DealID:      d.ID,
		Type:        docType,
		Description: description,
		Status:      DocumentStatusPending,
	}
	d.Documents = append(d.Documents, doc)
}

func (d *Deal) UpdateDocument(docID, url, userID string) {
	for i, doc := range d.Documents {
		if doc.ID == docID {
			now := time.Now()
			d.Documents[i].URL = url
			d.Documents[i].UploadedBy = userID
			d.Documents[i].UploadedAt = &now
			d.Documents[i].Status = DocumentStatusUploaded
			return
		}
	}
}

func (d *Deal) AddHistory(status Status, userID, notes string) {
	h := History{
		ID:        uuid.New().String(),
		DealID:    d.ID,
		Status:    status,
		Timestamp: time.Now(),
		UserID:    userID,
		Notes:     notes,
	}
	d.History = append(d.History, h)
}

func (d *Deal) AddProposal(value float64, paymentMethod string, installments int, downPayment float64, createdBy, notes string) {
	p := Proposal{
		ID:            uuid.New().String(),
		Value:         value,
		PaymentMethod: paymentMethod,
		Installments:  installments,
		DownPayment:   downPayment,
		Status:        ProposalStatusDraft,
		CreatedAt:     time.Now(),
		CreatedBy:     createdBy,
		Notes:         notes,
	}
	d.Proposals = append(d.Proposals, p)
}

func (d *Deal) UpdateDueDiligence(score *int, cndStatus, legalOpinion, status string) {
	if d.DueDiligence == nil {
		d.DueDiligence = &DueDiligence{}
	}
	d.DueDiligence.UpdatedAt = time.Now()
	if score != nil {
		d.DueDiligence.ScoreSerasa = score
	}
	if cndStatus != "" {
		d.DueDiligence.CNDStatus = cndStatus
	}
	if legalOpinion != "" {
		d.DueDiligence.LegalOpinion = legalOpinion
	}
	if status != "" {
		d.DueDiligence.Status = status
	}
}

func (d *Deal) AddSigner(name, email string, role SignatoryRole) error {
	// Validate role based on deal type
	switch d.Type {
	case TypeSale:
		if role != SignatoryRoleComprador && role != SignatoryRoleVendedor && role != SignatoryRoleAvalista && role != SignatoryRoleTestemunha && role != SignatoryRoleProprietario {
			return fmt.Errorf("invalid signatory role '%s' for sale deal", role)
		}
	case TypeRent:
		if role != SignatoryRoleInquilino && role != SignatoryRoleProprietario && role != SignatoryRoleFiador && role != SignatoryRoleTestemunha && role != SignatoryRoleLocador && role != SignatoryRoleLocatario {
			return fmt.Errorf("invalid signatory role '%s' for rental deal", role)
		}
	}

	s := Signer{
		ID:     uuid.New().String(),
		Name:   name,
		Email:  email,
		Role:   role,
		Status: SignerStatusPending,
	}
	d.Signers = append(d.Signers, s)
	return nil
}

func (d *Deal) UpdateSignerStatus(signerID string, status SignerStatus, signatureURL string) {
	for i, s := range d.Signers {
		if s.ID == signerID {
			d.Signers[i].Status = status
			if status == SignerStatusSigned {
				now := time.Now()
				d.Signers[i].SignedAt = &now
				d.Signers[i].SignatureURL = signatureURL
			}
			return
		}
	}
}

// ── Checklist (document checklist for esteira digital) ──

type ChecklistItemStatus string

const (
	ChecklistPending  ChecklistItemStatus = "PENDING"
	ChecklistUploaded ChecklistItemStatus = "UPLOADED"
	ChecklistApproved ChecklistItemStatus = "APPROVED"
	ChecklistRejected ChecklistItemStatus = "REJECTED"
)

type ChecklistItemCategory string

const (
	CategoryPessoal    ChecklistItemCategory = "pessoal"
	CategoryFinanceiro ChecklistItemCategory = "financeiro"
	CategoryImovel     ChecklistItemCategory = "imovel"
	CategoryJuridico   ChecklistItemCategory = "juridico"
	CategoryOutros     ChecklistItemCategory = "outros"
)

type ChecklistItem struct {
	ID              string                `json:"id" bson:"_id"`
	Name            string                `json:"name" bson:"name"`
	Category        ChecklistItemCategory `json:"category" bson:"category"`
	Status          ChecklistItemStatus   `json:"status" bson:"status"`
	Required        bool                  `json:"required" bson:"required"`
	Description     string                `json:"description,omitempty" bson:"description,omitempty"`
	RejectionReason string                `json:"rejection_reason,omitempty" bson:"rejection_reason,omitempty"`
	FileURL         string                `json:"file_url,omitempty" bson:"file_url,omitempty"`
	StorageKey      string                `json:"storage_key,omitempty" bson:"storage_key,omitempty"`
	FileName        string                `json:"file_name,omitempty" bson:"file_name,omitempty"`
	ContentType     string                `json:"content_type,omitempty" bson:"content_type,omitempty"`
	FileSize        int64                 `json:"file_size,omitempty" bson:"file_size,omitempty"`
	UploadedBy      string                `json:"uploaded_by,omitempty" bson:"uploaded_by,omitempty"`
	UploadedAt      *time.Time            `json:"uploaded_at,omitempty" bson:"uploaded_at,omitempty"`
	ReviewedAt      *time.Time            `json:"reviewed_at,omitempty" bson:"reviewed_at,omitempty"`
	Solicited       bool                  `json:"solicited" bson:"solicited"`
	SolicitedAt     *time.Time            `json:"solicited_at,omitempty" bson:"solicited_at,omitempty"`
}

// InitChecklist replaces the entire checklist (used when applying a template).
func (d *Deal) InitChecklist(items []ChecklistItem) {
	for i := range items {
		if items[i].ID == "" {
			items[i].ID = uuid.New().String()
		}
		if items[i].Status == "" {
			items[i].Status = ChecklistPending
		}
	}
	d.Checklist = items
	d.UpdatedAt = time.Now()
}

// AddChecklistItem appends a single item to the checklist.
func (d *Deal) AddChecklistItem(name string, category ChecklistItemCategory, required bool, description string) {
	item := ChecklistItem{
		ID:          uuid.New().String(),
		Name:        name,
		Category:    category,
		Status:      ChecklistPending,
		Required:    required,
		Description: description,
	}
	d.Checklist = append(d.Checklist, item)
	d.UpdatedAt = time.Now()
}

// RemoveChecklistItem removes an item by ID.
func (d *Deal) RemoveChecklistItem(itemID string) {
	for i, item := range d.Checklist {
		if item.ID == itemID {
			d.Checklist = append(d.Checklist[:i], d.Checklist[i+1:]...)
			d.UpdatedAt = time.Now()
			return
		}
	}
}

// UpdateChecklistItemStatus updates the status of a checklist item.
func (d *Deal) UpdateChecklistItemStatus(itemID string, status ChecklistItemStatus, rejectionReason string) {
	now := time.Now()
	for i, item := range d.Checklist {
		if item.ID == itemID {
			d.Checklist[i].Status = status
			switch status {
			case ChecklistRejected:
				d.Checklist[i].RejectionReason = rejectionReason
				d.Checklist[i].ReviewedAt = &now
			case ChecklistApproved:
				d.Checklist[i].RejectionReason = ""
				d.Checklist[i].ReviewedAt = &now
			case ChecklistUploaded:
				d.Checklist[i].UploadedAt = &now
			}
			d.UpdatedAt = now
			return
		}
	}
}

// SolicitChecklistItem marks an item as solicited (requested from client).
func (d *Deal) SolicitChecklistItem(itemID string) {
	now := time.Now()
	for i, item := range d.Checklist {
		if item.ID == itemID {
			d.Checklist[i].Solicited = true
			d.Checklist[i].SolicitedAt = &now
			d.UpdatedAt = now
			return
		}
	}
}
