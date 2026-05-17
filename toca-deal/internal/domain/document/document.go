package document

import (
	"time"

	"github.com/google/uuid"
)

// ── Categories ──

type Category string

const (
	CategoryContrato    Category = "contrato"
	CategoryAditivo     Category = "aditivo"
	CategoryLaudo       Category = "laudo"
	CategoryVistoria    Category = "vistoria"
	CategoryProcuracao  Category = "procuracao"
	CategoryRecibo      Category = "recibo"
	CategoryNotificacao Category = "notificacao"
	CategoryFinanceiro  Category = "financeiro"
	CategoryJuridico    Category = "juridico"
	CategoryFiscal      Category = "fiscal"
	CategoryIdentidade  Category = "identidade"
	CategoryComprovante Category = "comprovante"
	CategoryFoto        Category = "foto"
	CategoryOutros      Category = "outros"
)

// ── Document Status ──

type DocumentStatus string

const (
	StatusRascunho             DocumentStatus = "rascunho"
	StatusPendente             DocumentStatus = "pendente"
	StatusPendenteAssinatura   DocumentStatus = "pendente_assinatura"
	StatusParcialmenteAssinado DocumentStatus = "parcialmente_assinado"
	StatusAssinado             DocumentStatus = "assinado"
	StatusExpirado             DocumentStatus = "expirado"
	StatusCancelado            DocumentStatus = "cancelado"
)

// PersistenceStatus tracks where the document's bytes physically live —
// orthogonal to DocumentStatus, which describes business state. A
// document can be StatusAssinado (legally signed via Clicksign) while
// still PersistencePending (the local Supabase copy is still being
// downloaded by the webhook subscriber). The UI uses this to show
// "Aguardando download da Clicksign" instead of falsely promising the
// local file is ready.
//
// See `docs/domain/documents-status-mapping.md` for the full lifecycle.
type PersistenceStatus string

const (
	// PersistencePending is the default — either nothing has been
	// uploaded yet (rascunho) or the signed PDF is still being fetched
	// from Clicksign. Surfaces in the UI as "aguardando arquivo".
	PersistencePending PersistenceStatus = "pending"
	// PersistenceStored means the bytes are durably persisted in the
	// `toca-documents` bucket and the FileHash field is the SHA-256 of
	// what landed. This is the only state in which audit-grade
	// integrity verification is meaningful.
	PersistenceStored PersistenceStatus = "stored"
	// PersistenceFailed means the persist pipeline ran but did not
	// succeed (download error from Clicksign, storage outage). Backfill
	// jobs target rows in this state — see DocumentService.BackfillUnstoredSignedPDFs.
	PersistenceFailed PersistenceStatus = "failed"
)

// AllDocumentStatuses is the canonical, ordered list of statuses the
// document layer understands. Mirrors `DOCUMENT_STATUSES` in
// `toka/src/app/lib/documents.ts` and the table in
// `docs/domain/documents-status-mapping.md` — update all three
// simultaneously when adding/removing a value. The parity test in
// mapping_test.go pins the expected set.
var AllDocumentStatuses = []DocumentStatus{
	StatusRascunho,
	StatusPendente,
	StatusPendenteAssinatura,
	StatusParcialmenteAssinado,
	StatusAssinado,
	StatusExpirado,
	StatusCancelado,
}

// AllCategories is the canonical, ordered list of categories. Mirrors
// `DOCUMENT_CATEGORIES` in `toka/src/app/lib/documents.ts`.
var AllCategories = []Category{
	CategoryContrato,
	CategoryAditivo,
	CategoryLaudo,
	CategoryVistoria,
	CategoryProcuracao,
	CategoryRecibo,
	CategoryNotificacao,
	CategoryFinanceiro,
	CategoryJuridico,
	CategoryFiscal,
	CategoryIdentidade,
	CategoryComprovante,
	CategoryFoto,
	CategoryOutros,
}

// ── Signer ──

type SignerStatus string

const (
	SignerPendente SignerStatus = "pendente"
	SignerAssinado SignerStatus = "assinado"
	SignerRecusado SignerStatus = "recusado"
)

type DocumentSigner struct {
	ID       string       `json:"id" bson:"id"`
	Name     string       `json:"name" bson:"name"`
	Email    string       `json:"email" bson:"email"`
	Role     string       `json:"role" bson:"role"`
	Status   SignerStatus `json:"status" bson:"status"`
	SignedAt *time.Time   `json:"signed_at,omitempty" bson:"signed_at,omitempty"`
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
	ID       string `json:"id" bson:"_id"`
	TenantID string `json:"tenant_id" bson:"tenant_id"`

	// File storage
	Name       string `json:"name" bson:"name"`
	FileURL    string `json:"file_url,omitempty" bson:"file_url,omitempty"`
	FileType   string `json:"file_type" bson:"file_type"`                         // MIME type: application/pdf, image/png, etc.
	FileSize   int64  `json:"file_size" bson:"file_size"`                         // bytes
	StorageKey string `json:"storage_key,omitempty" bson:"storage_key,omitempty"` // internal storage path
	// SHA-256 of the stored bytes, hex-encoded. Computed at upload time
	// (see DocumentService.Upload) so we can prove a signed PDF wasn't
	// silently swapped in storage, and so dedupe checks (e.g. the DOCX
	// idempotency in UploadDocxForContract) have a stable key. Empty for
	// legacy rows uploaded before this field existed — those can be
	// rehashed lazily on first download if integrity verification is ever
	// needed.
	FileHash string `json:"file_hash,omitempty" bson:"file_hash,omitempty"`
	// PersistenceStatus reports whether the bytes referenced by
	// StorageKey are actually present in the bucket. Distinct from
	// `Status` (business lifecycle) — a document can be `assinado` but
	// still `PersistencePending` during the brief window between
	// envelope_finished and PersistSignedContractPDF completing.
	PersistenceStatus PersistenceStatus `json:"persistence_status,omitempty" bson:"persistence_status,omitempty"`
	// LastPersistError captures the most recent failure reason from
	// PersistSignedContractPDF so operators and the backfill job have
	// breadcrumbs when investigating stuck documents. Cleared when a
	// later persist succeeds.
	LastPersistError string `json:"last_persist_error,omitempty" bson:"last_persist_error,omitempty"`
	// PersistAttemptedAt is the timestamp of the last persist attempt
	// (successful or not). Lets the backfill job target stale rows
	// older than N minutes without re-scanning everything.
	PersistAttemptedAt *time.Time `json:"persist_attempted_at,omitempty" bson:"persist_attempted_at,omitempty"`

	// Classification
	Category Category       `json:"category" bson:"category"`
	Status   DocumentStatus `json:"status" bson:"status"`

	// Entity linking: allows linking to any entity across services
	EntityID   string     `json:"entity_id,omitempty" bson:"entity_id,omitempty"`
	EntityType EntityType `json:"entity_type,omitempty" bson:"entity_type,omitempty"`

	// Legacy/compat: direct contract link (kept for backward compat, prefer entity_id+entity_type)
	ContractID string `json:"contract_id,omitempty" bson:"contract_id,omitempty"`

	// Provenance
	Source     Source    `json:"source" bson:"source"`
	UploadedBy string    `json:"uploaded_by" bson:"uploaded_by"`
	UploadDate time.Time `json:"upload_date" bson:"upload_date"`

	// Digital signatures
	Signers   []DocumentSigner `json:"signers" bson:"signers"`
	ExpiresAt *time.Time       `json:"expires_at,omitempty" bson:"expires_at,omitempty"`

	// Metadata
	Notes    string   `json:"notes,omitempty" bson:"notes,omitempty"`
	Tags     []string `json:"tags,omitempty" bson:"tags,omitempty"`
	Version  int      `json:"version" bson:"version"`
	ParentID string   `json:"parent_id,omitempty" bson:"parent_id,omitempty"` // for versioned docs

	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`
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
