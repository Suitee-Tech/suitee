-- Security hardening:
-- 1. Pin search_path on comm.set_whatsapp_sessions_updated_at() so schema
--    lookup never depends on caller search_path.
-- 2. Align comm.whatsapp_session_events RLS policies with
--    auth.jwt() -> 'app_metadata' ->> 'tenant_id' (matching
--    pkg/database/postgres.go and comm.whatsapp_sessions).

ALTER FUNCTION comm.set_whatsapp_sessions_updated_at()
    SET search_path = pg_catalog, comm;

DROP POLICY IF EXISTS tenant_isolation_select ON comm.whatsapp_session_events;
CREATE POLICY tenant_isolation_select
    ON comm.whatsapp_session_events
    FOR SELECT
    USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')
    );

DROP POLICY IF EXISTS tenant_isolation_modify ON comm.whatsapp_session_events;
CREATE POLICY tenant_isolation_modify
    ON comm.whatsapp_session_events
    FOR ALL
    USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')
    )
    WITH CHECK (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')
    );
