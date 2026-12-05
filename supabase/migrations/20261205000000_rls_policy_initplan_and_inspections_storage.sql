-- Batch E security & performance hardening for RLS, role grants, and storage.objects:
-- 1. Consolidate overlapping permissive policies (FOR SELECT + FOR ALL) on
--    comm.whatsapp_sessions, comm.whatsapp_session_events,
--    core.property_price_history, and core.property_owner_history into single
--    TO authenticated policies wrapping auth.jwt() in (SELECT auth.jwt()) for
--    per-statement initplan evaluation.
-- 2. Grant runtime schema/table privileges on comm.whatsapp_sessions and
--    comm.whatsapp_session_events idempotently to toca_app, toca_service, and
--    authenticated.
-- 3. Add a guarded tenant-prefix storage.objects policy for the private
--    toca-inspections bucket matching tenants/<tenant_id>/... object keys.

-- ── 1. Consolidated initplan RLS policies ────────────────────────────────────

DROP POLICY IF EXISTS tenant_isolation_select ON comm.whatsapp_sessions;
DROP POLICY IF EXISTS tenant_isolation_modify ON comm.whatsapp_sessions;
DROP POLICY IF EXISTS tenant_isolation_all ON comm.whatsapp_sessions;
CREATE POLICY tenant_isolation_all ON comm.whatsapp_sessions
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    )
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_select ON comm.whatsapp_session_events;
DROP POLICY IF EXISTS tenant_isolation_modify ON comm.whatsapp_session_events;
DROP POLICY IF EXISTS tenant_isolation_all ON comm.whatsapp_session_events;
CREATE POLICY tenant_isolation_all ON comm.whatsapp_session_events
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )
    )
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )
    );

DROP POLICY IF EXISTS tenant_isolation_select ON core.property_price_history;
DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_price_history;
DROP POLICY IF EXISTS tenant_isolation_all ON core.property_price_history;
CREATE POLICY tenant_isolation_all ON core.property_price_history
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    )
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_select ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_all ON core.property_owner_history;
CREATE POLICY tenant_isolation_all ON core.property_owner_history
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    )
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

-- ── 2. Runtime grants for comm.whatsapp_* tables ─────────────────────────────

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT USAGE ON SCHEMA comm TO authenticated;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE comm.whatsapp_sessions, comm.whatsapp_session_events
            TO authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        GRANT USAGE ON SCHEMA comm TO toca_app;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE comm.whatsapp_sessions, comm.whatsapp_session_events
            TO toca_app;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_service') THEN
        GRANT USAGE ON SCHEMA comm TO toca_service;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE comm.whatsapp_sessions, comm.whatsapp_session_events
            TO toca_service;
    END IF;
END $$;

-- ── 3. Private storage.objects tenant isolation for toca-inspections ─────────

DO $$
BEGIN
    IF to_regclass('storage.objects') IS NULL THEN
        RETURN;
    END IF;

    BEGIN
        DROP POLICY IF EXISTS tenant_folder_toca_inspections ON storage.objects;
        CREATE POLICY tenant_folder_toca_inspections ON storage.objects
            FOR ALL TO authenticated
            USING (
                bucket_id = 'toca-inspections'
                AND (storage.foldername(name))[1] = 'tenants'
                AND (storage.foldername(name))[2] = NULLIF(
                    (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
                    ''
                )
            )
            WITH CHECK (
                bucket_id = 'toca-inspections'
                AND (storage.foldername(name))[1] = 'tenants'
                AND (storage.foldername(name))[2] = NULLIF(
                    (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
                    ''
                )
            );
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'Skipping tenant_folder_toca_inspections on storage.objects: role "%" lacks privilege', current_user;
    END;
END $$;
