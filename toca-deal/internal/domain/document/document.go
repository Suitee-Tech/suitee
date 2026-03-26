package document

import (
	"time"

	"github.com/google/uuid"
)

// ── Categories ──

type Category string

const (
	CategoryContrato     Category = "contrato"
	CategoryAditivo      Category = "aditivo"
	CategoryLaudo        Category = "laudo"
	CategoryVistoria     Category = "vistoria"
	CategoryProcuracao   Category = "procuracao"
	CategoryRecibo       Category = "recibo"
	CategoryNotificacao  Category = "notificacao"
	CategoryFinanceiro   Category = "financeiro"
	CategoryJuridico     Category = "juridico"
	CategoryFiscal       Category = "fiscal"
	CategoryIdentidade   Category = "identidade"
	CategoryComprovante  Category = "comprovante"
	CategoryFoto         Category = "foto"
	CategoryOutros       Category = "outros"
)

// ── Document Status ──

type DocumentStatus string

const (
	StatusRascunho            DocumentStatus = "rascunho"
	StatusPendente            DocumentStatus = "pendente"
	StatusPendenteAssinatura  DocumentStatus = "pendente_assinatura"
	StatusParcialmenteAssinado DocumentStatus = "parcialmente_assinado"
	StatusAssinado            DocumentStatus = "assinado"
	StatusExpirado            DocumentStatus = "expirado"
	StatusCancelado           DocumentStatus = "cancelado"
)

// ── Signer ──

type SignerStatus string

const (
	SignerPendente SignerStatus = "pendente"
	SignerAssinado SignerStatus = "assinado"
	SignerRecusado SignerStatus = "recusado"
)

type DocumentSigner struct {
	ID       string      `json:"id" bson:"id"`
	Name     string      `json:"name" bson:"name"`
	Email    string      `json:"email" bson:"email"`
	Role     string      `json:"role" bson:"role"`
	Status   SignerStatus `json:"status" bson:"status"`
	SignedAt *time.Time  `json:"signed_at,omitempty" bson:"signed_at,omitempty"`
}

// ── Entity Types (what the document is linked to) ──

type EntityType string

const (
	EntityContract   EntityType = "contract"
	EntityDeal       EntityType = "deal"
	EntityProperty   EntityType = "property"
	EntityLead       EntityType = "lead"
	EntityInspection EntityType = "inspection"
	EntityFiscal     EntityType = "fiscal"
	EntityChecklist  EntityType = "checklist"
	EntityGeneral    EntityType = "general"
)

// ── Source (which service created the document) ──

type Source string

const (
	SourceDeal      Source = "toca-deal"
	SourceCore      Source = "toca-core"
	SourceFinancial Source = "toca-financial"
	SourceOps       Source = "toca-ops"
	SourceComm      Source = "toca-comm"
	SourcePortal    Source = "portal"
	SourceManual    Source = "manual"
)

// ── Document: single source of truth ──

type Document struct {
	ID         string         `json:"id" bson:"_id"`
	TenantID   string         `json:"tenant_id" bson:"tenant_id"`

	// File storage
	Name       string         `json:"name" bson:"name"`
	FileURL    string         `json:"file_url,omitempty" bson:"file_url,omitempty"`
	FileType   string         `json:"file_type" bson:"file_type"`       // MIME type: application/pdf, image/png, etc.
	FileSize   int64          `json:"file_size" bson:"file_size"`       // bytes
	StorageKey string         `json:"storage_key,omitempty" bson:"storage_key,omitempty"` // internal storage path

	// Classification
	Category   Category       `json:"category" bson:"category"`
	Status     DocumentStatus `json:"status" bson:"status"`

	// Entity linking: allows linking to any entity across services
	EntityID   string         `json:"entity_id,omitempty" bson:"entity_id,omitempty"`
	EntityType EntityType     `json:"entity_type,omitempty" bson:"entity_type,omitempty"`

	// Legacy/compat: direct contract link (kept for backward compat, prefer entity_id+entity_type)
	ContractID string         `json:"contract_id,omitempty" bson:"contract_id,omitempty"`

	// Provenance
	Source     Source         `json:"source" bson:"source"`
	UploadedBy string        `json:"uploaded_by" bson:"uploaded_by"`
	UploadDate time.Time      `json:"upload_date" bson:"upload_date"`

	// Digital signatures
	Signers    []DocumentSigner `json:"signers" bson:"signers"`
	ExpiresAt  *time.Time       `json:"expires_at,omitempty" bson:"expires_at,omitempty"`

	// Metadata
	Notes      string         `json:"notes,omitempty" bson:"notes,omitempty"`
	Tags       []string       `json:"tags,omitempty" bson:"tags,omitempty"`
	Version    int            `json:"version" bson:"version"`
	ParentID   string         `json:"parent_id,omitempty" bson:"parent_id,omitempty"` // for versioned docs

	CreatedAt  time.Time      `json:"created_at" bson:"created_at"`
	UpdatedAt  time.Time      `json:"updated_at" bson:"updated_at"`
}

// New creates a new Document as single source of truth.
// EntityID + EntityType link it to any entity across all microservices.
func New(name string, category Category, fileType string, fileSize int64, uploadedBy, tenantID string) *Document {
	now := time.Now()
	return &Document{
		ID:         uuid.New().String(),
		TenantID:   tenantID,
		Name:       name,
		Category:   category,
		FileType:   fileType,
		FileSize:   fileSize,
		Status:     StatusPendente,
		Source:     SourceManual,
		UploadedBy: uploadedBy,
		UploadDate: now,
		Signers:    []DocumentSigner{},
		Tags:       []string{},
		Version:    1,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
}

// LinkToEntity sets the entity association for the document
func (d *Document) LinkToEntity(entityID string, entityType EntityType) {
	d.EntityID = entityID
	d.EntityType = entityType
	d.UpdatedAt = time.Now()
}

// LinkToContract sets the contract association (backward compat + entity link)
func (d *Document) LinkToContract(contractID string) {
	d.ContractID = contractID
	d.EntityID = contractID
	d.EntityType = EntityContract
	d.UpdatedAt = time.Now()
}
