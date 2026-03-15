package auth

import "context"

type Repository interface {
	Create(ctx context.Context, cred *Credential) error
	GetByEmail(ctx context.Context, email string) (*Credential, error)
	GetByAccountID(ctx context.Context, accountID string) (*Credential, error)
	UpdatePassword(ctx context.Context, email, passwordHash string) error
	VerifyEmail(ctx context.Context, email string) error
}

type PasswordResetRepository interface {
	Create(ctx context.Context, reset *PasswordResetToken) error
	GetByToken(ctx context.Context, token string) (*PasswordResetToken, error)
	MarkAsUsed(ctx context.Context, token string) error
}
