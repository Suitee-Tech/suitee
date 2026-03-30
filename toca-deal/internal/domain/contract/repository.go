package contract

import "context"

type Repository interface {
	Create(ctx context.Context, contract *Contract) error
	GetByID(ctx context.Context, tenantID, id string) (*Contract, error)
	GetByDealID(ctx context.Context, tenantID, dealID string) ([]*Contract, error)
	Update(ctx context.Context, contract *Contract) error
	Delete(ctx context.Context, id, tenantID string) error
	List(ctx context.Context, tenantID string, status *Status) ([]*Contract, error)
}

type TemplateRepository interface {
	CreateTemplate(ctx context.Context, tpl *ContractTemplate) error
	GetTemplateByID(ctx context.Context, tenantID, id string) (*ContractTemplate, error)
	ListTemplates(ctx context.Context, tenantID string) ([]*ContractTemplate, error)
	UpdateTemplate(ctx context.Context, tpl *ContractTemplate) error
	DeleteTemplate(ctx context.Context, id, tenantID string) error
}
