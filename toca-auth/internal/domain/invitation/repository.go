package invitation

import "context"

type Repository interface {
	Create(ctx context.Context, invite *Invitation) error
	GetByToken(ctx context.Context, token string) (*Invitation, error)
	GetByEmailAndCompany(ctx context.Context, email, companyID string) (*Invitation, error)
	UpdateStatus(ctx context.Context, companyID, id, status string) error
	ListByCompany(ctx context.Context, companyID string) ([]*Invitation, error)
}
