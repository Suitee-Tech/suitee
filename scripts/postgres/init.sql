CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS crm;
CREATE SCHEMA IF NOT EXISTS events;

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

CREATE TABLE IF NOT EXISTS auth.password_resets (
  id UUID PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS auth.user_preferences (
  account_id UUID PRIMARY KEY,
  metadata JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS crm.brokers (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  metadata JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_brokers_tenant_id ON crm.brokers(tenant_id);

CREATE TABLE IF NOT EXISTS events.outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NULL,
  event_name TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_outbox_events_status_created_at ON events.outbox_events(status, created_at);
