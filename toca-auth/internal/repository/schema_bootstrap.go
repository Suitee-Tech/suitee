package repository

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
)

func BootstrapAuthSchema(ctx context.Context, db *database.PostgresDB) error {
	_, err := db.ExecContext(ctx, `
		CREATE EXTENSION IF NOT EXISTS pgcrypto;
		CREATE SCHEMA IF NOT EXISTS auth;

		CREATE TABLE IF NOT EXISTS auth.accounts (
			id UUID PRIMARY KEY,
			metadata JSONB NOT NULL
		);

		CREATE TABLE IF NOT EXISTS auth.credentials (
			id UUID PRIMARY KEY,
			email TEXT NOT NULL UNIQUE,
			account_id UUID NOT NULL,
			metadata JSONB NOT NULL
		);
		CREATE INDEX IF NOT EXISTS idx_auth_credentials_account_id ON auth.credentials(account_id);

		CREATE TABLE IF NOT EXISTS auth.invitations (
			id UUID PRIMARY KEY,
			company_id UUID NOT NULL,
			email TEXT NOT NULL,
			token TEXT NOT NULL UNIQUE,
			status TEXT NOT NULL,
			metadata JSONB NOT NULL
		);
		CREATE INDEX IF NOT EXISTS idx_auth_invitations_company_id ON auth.invitations(company_id);
		CREATE INDEX IF NOT EXISTS idx_auth_invitations_email ON auth.invitations(email);

		CREATE TABLE IF NOT EXISTS auth.groups (
			id UUID PRIMARY KEY,
			company_id UUID NOT NULL,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
		CREATE INDEX IF NOT EXISTS idx_auth_groups_company_id ON auth.groups(company_id);

		CREATE TABLE IF NOT EXISTS auth.password_resets (
			id UUID PRIMARY KEY,
			token TEXT NOT NULL UNIQUE,
			metadata JSONB NOT NULL
		);

		CREATE TABLE IF NOT EXISTS auth.user_preferences (
			account_id UUID PRIMARY KEY,
			metadata JSONB NOT NULL
		);

		CREATE TABLE IF NOT EXISTS auth.tenant_settings (
			tenant_id UUID PRIMARY KEY,
			metadata JSONB NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			deleted_at TIMESTAMPTZ NULL
		);
	`)
	return err
}

