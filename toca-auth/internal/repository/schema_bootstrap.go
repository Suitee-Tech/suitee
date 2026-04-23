package repository

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
)

func BootstrapAuthSchema(ctx context.Context, db *database.PostgresDB) error {
	_, err := db.ExecContext(ctx, `
		CREATE EXTENSION IF NOT EXISTS pgcrypto;
		CREATE SCHEMA IF NOT EXISTS toca_auth;

		CREATE TABLE IF NOT EXISTS toca_auth.accounts (
			id UUID PRIMARY KEY,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		ALTER TABLE toca_auth.accounts
			ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

		CREATE TABLE IF NOT EXISTS toca_auth.credentials (
			id UUID PRIMARY KEY,
			email TEXT NOT NULL UNIQUE,
			account_id UUID NOT NULL,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		ALTER TABLE toca_auth.credentials
			ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
		CREATE INDEX IF NOT EXISTS idx_auth_credentials_account_id ON toca_auth.credentials(account_id);

		CREATE TABLE IF NOT EXISTS toca_auth.invitations (
			id UUID PRIMARY KEY,
			company_id UUID NOT NULL,
			email TEXT NOT NULL,
			token TEXT NOT NULL UNIQUE,
			status TEXT NOT NULL,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			deleted_at TIMESTAMPTZ NULL
		);
		ALTER TABLE toca_auth.invitations
			ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;
		CREATE INDEX IF NOT EXISTS idx_auth_invitations_company_id ON toca_auth.invitations(company_id);
		CREATE INDEX IF NOT EXISTS idx_auth_invitations_email ON toca_auth.invitations(email);
		CREATE INDEX IF NOT EXISTS idx_auth_invitations_deleted_at ON toca_auth.invitations(deleted_at);

		CREATE TABLE IF NOT EXISTS toca_auth.groups (
			id UUID PRIMARY KEY,
			company_id UUID NOT NULL,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		CREATE INDEX IF NOT EXISTS idx_auth_groups_company_id ON toca_auth.groups(company_id);

		CREATE TABLE IF NOT EXISTS toca_auth.password_resets (
			id UUID PRIMARY KEY,
			token TEXT NOT NULL UNIQUE,
			metadata JSONB NOT NULL
		);

		CREATE TABLE IF NOT EXISTS toca_auth.user_preferences (
			account_id UUID PRIMARY KEY,
			metadata JSONB NOT NULL
		);

		CREATE TABLE IF NOT EXISTS toca_auth.tenant_settings (
			tenant_id UUID PRIMARY KEY,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			deleted_at TIMESTAMPTZ NULL
		);
	`)
	return err
}
