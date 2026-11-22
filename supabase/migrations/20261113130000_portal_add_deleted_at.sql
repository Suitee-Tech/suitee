-- Migration: add deleted_at soft-delete column to portal tables (runs before 20261113140000_portal_integrations_hardening)
--
-- Context: portal.integrations, portal.sync_history and portal.leads were
-- created in 20231026000000_init_jsonb_pilot.sql without a deleted_at column.
-- The toca-portal Go repository uses `deleted_at IS NULL` guards in every
-- SELECT/UPDATE/DELETE query and also issues `SET deleted_at = NOW()` for
-- soft-deletes. Without this column all queries fail with:
--   ERROR: column "deleted_at" does not exist (SQLSTATE 42703)
-- causing a 500 on every integration create/read/update/delete endpoint.
--
-- portal.feed_cache already has deleted_at (added in 20260421120000).
-- This migration is idempotent: IF NOT EXISTS / ADD COLUMN IF NOT EXISTS.

ALTER TABLE portal.integrations
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

ALTER TABLE portal.sync_history
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

ALTER TABLE portal.leads
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- Partial indexes to speed up the common WHERE deleted_at IS NULL filter.
CREATE INDEX IF NOT EXISTS idx_portal_integrations_not_deleted
  ON portal.integrations (tenant_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_portal_sync_history_not_deleted
  ON portal.sync_history (tenant_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_portal_leads_not_deleted
  ON portal.leads (tenant_id)
  WHERE deleted_at IS NULL;
