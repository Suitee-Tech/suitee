-- AWS RDS Compatibility Migration
-- =================================
-- Esta migration instala as funções e roles que o Supabase cria automaticamente
-- mas o Amazon RDS PostgreSQL (ou Postgres puro) não tem.
-- No Supabase local/CLI ela é totalmente idempotente e segura (ignora schema/
-- funções já gerenciadas por supabase_auth_admin).
--
-- auth.jwt() e auth.uid() leem request.jwt.claims injetado pelo hook
-- BeforeAcquire do pgxpool em pkg/database/postgres.go.

-- ─── Schema auth (Supabase cria automaticamente; RDS não tem) ────────────────
CREATE SCHEMA IF NOT EXISTS auth;

-- ─── Funções auth.jwt(), auth.uid() e auth.role() ────────────────────────────
DO $$
BEGIN
  IF to_regprocedure('auth.jwt()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.jwt()
        RETURNS jsonb
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = auth, public
      AS $body$
        SELECT COALESCE(
          NULLIF(current_setting('request.jwt.claims', true), '')::jsonb,
          '{}'::jsonb
        )
      $body$;
    $fn$;
  END IF;

  IF to_regprocedure('auth.uid()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.uid()
        RETURNS uuid
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = auth, public
      AS $body$
        SELECT NULLIF(
          COALESCE(auth.jwt() ->> 'sub', auth.jwt() -> 'app_metadata' ->> 'account_id'),
          ''
        )::uuid
      $body$;
    $fn$;
  END IF;

  IF to_regprocedure('auth.role()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION auth.role()
        RETURNS text
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = auth, public
      AS $body$
        SELECT COALESCE(
          NULLIF(auth.jwt() ->> 'role', ''),
          current_user::text
        )
      $body$;
    $fn$;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping auth.* function creation: managed by Supabase role';
END
$$;

-- ─── Roles necessárias pelas policies RLS existentes ─────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
    CREATE ROLE toca_app NOLOGIN INHERIT NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_service') THEN
    CREATE ROLE toca_service NOLOGIN INHERIT BYPASSRLS;
  END IF;

  IF to_regrole('toca_app') IS NOT NULL THEN
    GRANT authenticated TO toca_app;
  END IF;
  IF to_regrole('toca_service') IS NOT NULL THEN
    GRANT service_role TO toca_service;
  END IF;
  IF to_regrole('suitee_app') IS NOT NULL THEN
    GRANT authenticated TO suitee_app;
  END IF;
  IF to_regrole('suitee_service') IS NOT NULL THEN
    GRANT service_role TO suitee_service;
  END IF;
EXCEPTION
  WHEN insufficient_privilege OR undefined_object THEN
    RAISE NOTICE 'Skipping role bootstrap: insufficient privilege or missing role in current database environment';
END
$$;

-- Permissões de execução das funções de compatibilidade auth.*
DO $$
BEGIN
  GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role, toca_app, toca_service;
  IF to_regprocedure('auth.jwt()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION auth.jwt() TO authenticated, anon, service_role, toca_app, toca_service;
  END IF;
  IF to_regprocedure('auth.uid()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon, service_role, toca_app, toca_service;
  END IF;
  IF to_regprocedure('auth.role()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION auth.role() TO authenticated, anon, service_role, toca_app, toca_service;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping auth.* grants: managed by Supabase role';
END
$$;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping uuid-ossp extension bootstrap: insufficient privilege';
END
$$;
