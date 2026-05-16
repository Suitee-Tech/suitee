package account

import "context"

type Repository interface {
	Create(ctx context.Context, acc *Account) error
	GetByID(ctx context.Context, id string) (*Account, error)
	GetByIndividualEmail(ctx context.Context, email string) (*Account, error)
	GetByIndividualPhone(ctx context.Context, phone string) (*Account, error)
	Update(ctx context.Context, acc *Account) error
	Delete(ctx context.Context, id string) error
	GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*Account, error)
	GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*Account, error)
}
