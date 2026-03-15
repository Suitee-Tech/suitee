package document

import (
	"time"

	"github.com/google/uuid"
)

type Category string

const (
	CategoryContrato    Category = "contrato"
	CategoryVistoria    Category = "vistoria"
	CategoryFinanceiro  Category = "financeiro"
	CategoryJuridico    Category = "juridico"
	CategoryOutros      Category = "outros"
)

type DocumentStatus string

const (
	StatusPendente  DocumentStatus = "pendente"
	StatusAssinado  DocumentStatus = "assinado"
	StatusExpirado  DocumentStatus = "expirado"
	StatusCancelado DocumentStatus = "cancelado"
)

type SignerStatus string

const (
	SignerPendente  SignerStatus = "pendente"
	SignerAssinado  SignerStatus = "assinado"
	SignerRecusado  SignerStatus = "recusado"
)

type DocumentSigner struct {
	ID        string      `json:"id" bson:"id"`
	Name      string      `json:"name" bson:"name"`
	Email     string      `json:"email" bson:"email"`
	Role      string      `json:"role" bson:"role"`
	Status    SignerStatus `json:"status" bson:"status"`
	SignedAt  *time.Time  `json:"signed_at,omitempty" bson:"signed_at,omitempty"`
}

type Document struct {
	ID          string          `json:"id" bson:"_id"`
	ContractID  string          `json:"contract_id" bson:"contract_id"`
	Name        string          `json:"name" bson:"name"`
	Category    Category        `json:"category" bson:"category"`
	FileType    string          `json:"file_type" bson:"file_type"`
	FileSize    int64           `json:"file_size" bson:"file_size"`
	UploadDate  time.Time       `json:"upload_date" bson:"upload_date"`
	UploadedBy  string          `json:"uploaded_by" bson:"uploaded_by"`
	Status      DocumentStatus  `json:"status" bson:"status"`
	Signers     []DocumentSigner `json:"signers" bson:"signers"`
	ExpiresAt   *time.Time      `json:"expires_at,omitempty" bson:"expires_at,omitempty"`
	Notes       string          `json:"notes,omitempty" bson:"notes,omitempty"`
	TenantID    string          `json:"tenant_id" bson:"tenant_id"`
	CreatedAt   time.Time       `json:"created_at" bson:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at" bson:"updated_at"`
}

func New(contractID, name string, category Category, fileType string, fileSize int64, uploadedBy, tenantID string) *Document {
	now := time.Now()
	return &Document{
		ID:         uuid.New().String(),
		ContractID: contractID,
		Name:       name,
		Category:   category,
		FileType:   fileType,
		FileSize:   fileSize,
		UploadDate: now,
		UploadedBy: uploadedBy,
		Status:     StatusPendente,
		Signers:    []DocumentSigner{},
		TenantID:   tenantID,
		CreatedAt:  now,
		UpdatedAt:  now,
	}
}

type Repository interface {
	Create(ctx interface{}, d *Document) error
	GetByID(ctx interface{}, id string) (*Document, error)
	Update(ctx interface{}, d *Document) error
	Delete(ctx interface{}, id, tenantID string) error
	ListByContract(ctx interface{}, contractID, tenantID string) ([]*Document, error)
	List(ctx interface{}, tenantID string, limit, offset int64) ([]*Document, int64, error)
}
