-- ============================================================================
-- Finalize Supabase integration: schema reconciliation + RLS + storage buckets.
--
-- This migration consolidates three previously external scripts that were only
-- applied to the local Docker Postgres and never to the remote Supabase
-- project:
--   * scripts/postgres/reconcile.sql        (adds missing columns)
--   * scripts/postgres/supabase_rls.sql     (enables RLS per table)
--   * scripts/postgres/supabase_buckets.sql (creates storage buckets + RLS)
--
-- It is fully idempotent: safe to re-run on any DB, including fresh installs
-- (supabase db reset) and partial / already-reconciled projects. It also
-- handles naming drift between the initial pilot migration
-- (20231026000000_init_jsonb_pilot.sql) and the canonical names referenced by
-- the Go services.
--
-- NOTE: From this point on, schema changes live in NEW timestamped migrations.
-- Do NOT edit scripts/postgres/{init,reconcile,supabase_rls,supabase_buckets}.sql.
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 1. Extensions + schemas
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS events;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS crm;
CREATE SCHEMA IF NOT EXISTS deal;
CREATE SCHEMA IF NOT EXISTS financial;
CREATE SCHEMA IF NOT EXISTS ops;
CREATE SCHEMA IF NOT EXISTS portal;
CREATE SCHEMA IF NOT EXISTS comm;
CREATE SCHEMA IF NOT EXISTS calendar;


-- ---------------------------------------------------------------------------
-- 2. Rename drifted tables to the canonical names that the Go code uses.
-- Guards ensure the rename only runs when the drifted name exists and the
-- canonical name does not. If both exist, a manual reconciliation is required
-- and this section is a no-op (intentional).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('core.appearance') IS NOT NULL
     AND to_regclass('core.appearance_settings') IS NULL THEN
    ALTER TABLE core.appearance RENAME TO appearance_settings;
  END IF;

  IF to_regclass('core.settings') IS NOT NULL
     AND to_regclass('core.company_settings') IS NULL THEN
    ALTER TABLE core.settings RENAME TO company_settings;
  END IF;

  IF to_regclass('core.permissions') IS NOT NULL
     AND to_regclass('core.role_permissions') IS NULL THEN
    ALTER TABLE core.permissions RENAME TO role_permissions;
  END IF;

  IF to_regclass('auth.preferences') IS NOT NULL
     AND to_regclass('auth.user_preferences') IS NULL THEN
    ALTER TABLE auth.preferences RENAME TO user_preferences;
  END IF;
END $$;


-- ---------------------------------------------------------------------------
-- 3. Tables that the Go code references but are missing from the initial
-- pilot migration. Shapes match scripts/postgres/init.sql.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS core.company_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS core.appearance_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS core.role_permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS auth.user_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm.roulette_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS crm.roulette_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS portal.integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS portal.sync_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS portal.leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS financial.nfse (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS financial.dimob (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS financial.informes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS financial.rental_charge_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ NULL
);


-- ---------------------------------------------------------------------------
-- 4. Column reconciliation. Every tenant-aware table must have deleted_at and
-- updated_at (the Go repos rely on soft-delete filters like
-- "WHERE deleted_at IS NULL"). The loop skips tables without tenant_id so
-- event/audit tables are left untouched.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS s, c.relname AS t
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r'
      AND n.nspname IN ('auth','core','crm','deal','financial','ops','portal','comm','calendar')
      AND EXISTS (
        SELECT 1 FROM information_schema.columns ic
        WHERE ic.table_schema = n.nspname
          AND ic.table_name = c.relname
          AND ic.column_name = 'tenant_id'
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL',
      r.s, r.t
    );
    EXECUTE format(
      'ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()',
      r.s, r.t
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON %I.%I (tenant_id, deleted_at)',
      'idx_' || r.s || '_' || r.t || '_tenant_deleted_at',
      r.s, r.t
    );
  END LOOP;
END $$;


-- ---------------------------------------------------------------------------
-- 5. Row-Level Security. One SELECT + one ALL policy per tenant-aware table,
-- filtered by the tenant_id from the Supabase-issued JWT
-- (app_metadata.tenant_id). New tenant-aware tables added by future
-- migrations are automatically covered on the next run.
--
-- Gated on auth.jwt() existence so this block no-ops against a plain Postgres
-- (local Docker profile) where the Supabase auth helper is not installed.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  IF to_regproc('auth.jwt()') IS NULL THEN
    RAISE NOTICE 'auth.jwt() not found; skipping RLS enablement (expected on plain Postgres)';
    RETURN;
  END IF;

  FOR r IN
    SELECT n.nspname AS s, c.relname AS t
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r'
      AND n.nspname IN ('auth','core','crm','deal','financial','ops','portal','comm','calendar')
      AND EXISTS (
        SELECT 1 FROM information_schema.columns ic
        WHERE ic.table_schema = n.nspname
          AND ic.table_name = c.relname
          AND ic.column_name = 'tenant_id'
      )
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', r.s, r.t);

    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_select ON %I.%I', r.s, r.t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_select ON %I.%I FOR SELECT USING (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid))',
      r.s, r.t
    );

    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_modify ON %I.%I', r.s, r.t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_modify ON %I.%I FOR ALL USING (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid)) WITH CHECK (tenant_id = ((auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')::uuid))',
      r.s, r.t
    );
  END LOOP;
END $$;


-- ---------------------------------------------------------------------------
-- 6. Storage buckets and per-bucket RLS. Gated on storage.buckets existence
-- so this block is a no-op on non-Supabase Postgres installations.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'storage.buckets not found; skipping storage bucket setup';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public) VALUES
    ('toca-avatars',            'toca-avatars',            true),
    ('toca-logos',              'toca-logos',              true),
    ('toca-property-images',    'toca-property-images',    true),
    ('toca-documents',          'toca-documents',          false),
    ('toca-message-attachments','toca-message-attachments',false)
  ON CONFLICT (id) DO NOTHING;

  EXECUTE 'ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY';

  EXECUTE 'DROP POLICY IF EXISTS public_read_toca_avatars ON storage.objects';
  EXECUTE 'CREATE POLICY public_read_toca_avatars ON storage.objects FOR SELECT USING (bucket_id = ''toca-avatars'')';
  EXECUTE 'DROP POLICY IF EXISTS tenant_folder_toca_avatars ON storage.objects';
  EXECUTE 'CREATE POLICY tenant_folder_toca_avatars ON storage.objects FOR ALL USING (bucket_id = ''toca-avatars'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')) WITH CHECK (bucket_id = ''toca-avatars'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id''))';

  EXECUTE 'DROP POLICY IF EXISTS public_read_toca_logos ON storage.objects';
  EXECUTE 'CREATE POLICY public_read_toca_logos ON storage.objects FOR SELECT USING (bucket_id = ''toca-logos'')';
  EXECUTE 'DROP POLICY IF EXISTS tenant_folder_toca_logos ON storage.objects';
  EXECUTE 'CREATE POLICY tenant_folder_toca_logos ON storage.objects FOR ALL USING (bucket_id = ''toca-logos'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')) WITH CHECK (bucket_id = ''toca-logos'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id''))';

  EXECUTE 'DROP POLICY IF EXISTS public_read_toca_property_images ON storage.objects';
  EXECUTE 'CREATE POLICY public_read_toca_property_images ON storage.objects FOR SELECT USING (bucket_id = ''toca-property-images'')';
  EXECUTE 'DROP POLICY IF EXISTS tenant_folder_toca_property_images ON storage.objects';
  EXECUTE 'CREATE POLICY tenant_folder_toca_property_images ON storage.objects FOR ALL USING (bucket_id = ''toca-property-images'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')) WITH CHECK (bucket_id = ''toca-property-images'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id''))';

  EXECUTE 'DROP POLICY IF EXISTS tenant_folder_toca_documents ON storage.objects';
  EXECUTE 'CREATE POLICY tenant_folder_toca_documents ON storage.objects FOR ALL USING (bucket_id = ''toca-documents'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')) WITH CHECK (bucket_id = ''toca-documents'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id''))';

  EXECUTE 'DROP POLICY IF EXISTS tenant_folder_toca_message_attachments ON storage.objects';
  EXECUTE 'CREATE POLICY tenant_folder_toca_message_attachments ON storage.objects FOR ALL USING (bucket_id = ''toca-message-attachments'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id'')) WITH CHECK (bucket_id = ''toca-message-attachments'' AND (storage.foldername(name))[1] = (auth.jwt() -> ''app_metadata'' ->> ''tenant_id''))';
END $$;
