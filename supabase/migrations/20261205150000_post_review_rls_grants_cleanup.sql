-- Post-review security, RLS initplan, runtime privilege, function search_path,
-- and legacy outbox status cleanup:
-- 1. Drop stale FOR ALL policy (`tenant_isolation`) on financial.platform_subscriptions
--    and revoke direct runtime write/admin grants from `toca_app` on append-only/
--    service-owned billing & ledger tables (`financial.journal_entries`,
--    `financial.platform_subscriptions`, `financial.platform_subscription_events`,
--    `financial.platform_subscription_payments`).
-- 2. Upgrade financial.journal_entries & financial.transfer_deduction_claims RLS
--    expressions to per-statement initplan `(SELECT auth.jwt())`.
-- 3. Consolidate overlapping permissive policies (FOR SELECT + FOR ALL) and add
--    `TO authenticated` + initplan `(SELECT auth.jwt())` + `NULLIF(..., '')` on
--    comm.notification_prefs, signature.clicksign_credentials,
--    signature.clicksign_credential_rotations, financial.tax_obligations,
--    financial.broker_advances, and financial.collection_agreements.
-- 4. Update toca_auth.accounts RLS policies to `(SELECT auth.uid())` and guard
--    Members array type before jsonb_array_elements.
-- 5. Tighten storage.objects tenant_folder_* policies to `TO authenticated` with
--    initplan `(SELECT auth.jwt())` inside an ownership-guarded block.
-- 6. Grant runtime table privileges on ops.suppliers to `toca_app` and `toca_service`.
-- 7. Pin `search_path` on public.generate_id() / public.generate_prefix_id(text)
--    when present.
-- 8. Archive legacy outbox rows that exhausted retries on unroutable broker
--    returns (`312 NO_ROUTE`) from `FAILED` to `UNROUTED`.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ── 1 & 2. Platform billing & journal ledger RLS + runtime privilege cleanup ──

DROP POLICY IF EXISTS tenant_isolation ON financial.platform_subscriptions;

DROP POLICY IF EXISTS tenant_isolation_select ON financial.journal_entries;
CREATE POLICY tenant_isolation_select ON financial.journal_entries
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        REVOKE INSERT, UPDATE, DELETE, TRUNCATE
            ON TABLE financial.platform_subscriptions,
                     financial.platform_subscription_payments,
                     financial.journal_entries
            FROM toca_app;
        REVOKE ALL
            ON TABLE financial.platform_subscription_events
            FROM toca_app;
    END IF;
END $$;

-- ── 3. Immutable transfer_deduction_claims initplan RLS ───────────────────────

DROP POLICY IF EXISTS tenant_isolation_select ON financial.transfer_deduction_claims;
CREATE POLICY tenant_isolation_select
    ON financial.transfer_deduction_claims
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_insert ON financial.transfer_deduction_claims;
CREATE POLICY tenant_isolation_insert
    ON financial.transfer_deduction_claims
    FOR INSERT TO authenticated
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

-- ── 4. Consolidated single FOR ALL TO authenticated initplan policies ──────────

-- UUID tenant_id tables
DROP POLICY IF EXISTS tenant_isolation ON comm.notification_prefs;
DROP POLICY IF EXISTS tenant_isolation_select ON comm.notification_prefs;
DROP POLICY IF EXISTS tenant_isolation_modify ON comm.notification_prefs;
DROP POLICY IF EXISTS tenant_isolation_all ON comm.notification_prefs;
CREATE POLICY tenant_isolation_all ON comm.notification_prefs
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

DROP POLICY IF EXISTS tenant_isolation ON signature.clicksign_credentials;
DROP POLICY IF EXISTS tenant_isolation_select ON signature.clicksign_credentials;
DROP POLICY IF EXISTS tenant_isolation_modify ON signature.clicksign_credentials;
DROP POLICY IF EXISTS tenant_isolation_all ON signature.clicksign_credentials;
CREATE POLICY tenant_isolation_all ON signature.clicksign_credentials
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

DROP POLICY IF EXISTS tenant_isolation ON signature.clicksign_credential_rotations;
DROP POLICY IF EXISTS tenant_isolation_select ON signature.clicksign_credential_rotations;
DROP POLICY IF EXISTS tenant_isolation_modify ON signature.clicksign_credential_rotations;
DROP POLICY IF EXISTS tenant_isolation_all ON signature.clicksign_credential_rotations;
CREATE POLICY tenant_isolation_all ON signature.clicksign_credential_rotations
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

-- TEXT tenant_id tables
DROP POLICY IF EXISTS tenant_isolation ON financial.tax_obligations;
DROP POLICY IF EXISTS tenant_isolation_select ON financial.tax_obligations;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.tax_obligations;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.tax_obligations;
CREATE POLICY tenant_isolation_all ON financial.tax_obligations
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

DROP POLICY IF EXISTS tenant_isolation ON financial.broker_advances;
DROP POLICY IF EXISTS tenant_isolation_select ON financial.broker_advances;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.broker_advances;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.broker_advances;
CREATE POLICY tenant_isolation_all ON financial.broker_advances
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

DROP POLICY IF EXISTS tenant_isolation ON financial.collection_agreements;
DROP POLICY IF EXISTS tenant_isolation_select ON financial.collection_agreements;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.collection_agreements;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.collection_agreements;
CREATE POLICY tenant_isolation_all ON financial.collection_agreements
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

-- ── 5. toca_auth.accounts initplan policies + Members array guard ────────────

DROP POLICY IF EXISTS account_isolation ON toca_auth.accounts;
DROP POLICY IF EXISTS account_insert_owner ON toca_auth.accounts;
DROP POLICY IF EXISTS account_update_owner ON toca_auth.accounts;
DROP POLICY IF EXISTS account_delete_owner ON toca_auth.accounts;

CREATE POLICY account_isolation ON toca_auth.accounts
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (
            metadata->>'Type' = 'company'
            AND (
                metadata->'Company'->>'OwnerID' = (SELECT auth.uid())::text
                OR (
                    jsonb_typeof(metadata->'Company'->'Members') = 'array'
                    AND EXISTS (
                        SELECT 1 FROM jsonb_array_elements(metadata->'Company'->'Members') AS m
                        WHERE m->>'account_id' = (SELECT auth.uid())::text
                          AND COALESCE((m->>'is_active')::boolean, true)
                    )
                )
            )
        )
    );

CREATE POLICY account_insert_owner ON toca_auth.accounts
    FOR INSERT TO authenticated
    WITH CHECK (
        id = (SELECT auth.uid())
        OR (
            metadata->>'Type' = 'company'
            AND metadata->'Company'->>'OwnerID' = (SELECT auth.uid())::text
        )
    );

CREATE POLICY account_update_owner ON toca_auth.accounts
    FOR UPDATE TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (
            metadata->>'Type' = 'company'
            AND (
                metadata->'Company'->>'OwnerID' = (SELECT auth.uid())::text
                OR (
                    jsonb_typeof(metadata->'Company'->'Members') = 'array'
                    AND EXISTS (
                        SELECT 1 FROM jsonb_array_elements(metadata->'Company'->'Members') AS m
                        WHERE m->>'account_id' = (SELECT auth.uid())::text
                          AND m->>'profile' IN ('owner', 'admin')
                          AND COALESCE((m->>'is_active')::boolean, true)
                    )
                )
            )
        )
    )
    WITH CHECK (
        id = (SELECT auth.uid())
        OR (
            metadata->>'Type' = 'company'
            AND (
                metadata->'Company'->>'OwnerID' = (SELECT auth.uid())::text
                OR (
                    jsonb_typeof(metadata->'Company'->'Members') = 'array'
                    AND EXISTS (
                        SELECT 1 FROM jsonb_array_elements(metadata->'Company'->'Members') AS m
                        WHERE m->>'account_id' = (SELECT auth.uid())::text
                          AND m->>'profile' IN ('owner', 'admin')
                          AND COALESCE((m->>'is_active')::boolean, true)
                    )
                )
            )
        )
    );

CREATE POLICY account_delete_owner ON toca_auth.accounts
    FOR DELETE TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (
            metadata->>'Type' = 'company'
            AND metadata->'Company'->>'OwnerID' = (SELECT auth.uid())::text
        )
    );

-- ── 6. storage.objects tenant_folder_* policies ──────────────────────────────

DO $$
DECLARE
    storage_objects_owner TEXT;
    bucket TEXT;
    pol TEXT;
    buckets CONSTANT TEXT[] := ARRAY[
        'toca-avatars',
        'toca-documents',
        'toca-logos',
        'toca-message-attachments',
        'toca-property-images'
    ];
BEGIN
    IF to_regclass('storage.objects') IS NULL THEN
        RETURN;
    END IF;

    SELECT r.rolname
    INTO storage_objects_owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE n.nspname = 'storage' AND c.relname = 'objects';

    IF storage_objects_owner IS NULL OR storage_objects_owner <> current_user THEN
        RETURN;
    END IF;

    BEGIN
        FOREACH bucket IN ARRAY buckets LOOP
            pol := 'tenant_folder_' || replace(bucket, '-', '_');
            EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol);
            EXECUTE format(
                $sql$
                    CREATE POLICY %I ON storage.objects
                        FOR ALL TO authenticated
                        USING (
                            bucket_id = %L
                            AND (storage.foldername(name))[1] = NULLIF(
                                (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
                                ''
                            )
                        )
                        WITH CHECK (
                            bucket_id = %L
                            AND (storage.foldername(name))[1] = NULLIF(
                                (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
                                ''
                            )
                        )
                $sql$,
                pol,
                bucket,
                bucket
            );
        END LOOP;
    EXCEPTION
        WHEN insufficient_privilege THEN
            RAISE NOTICE 'Skipping storage.objects hardening: role "%" lacks privilege', current_user;
    END;
END $$;

-- ── 7. ops.suppliers runtime grants ──────────────────────────────────────────

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        GRANT USAGE ON SCHEMA ops TO toca_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.suppliers TO toca_app;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_service') THEN
        GRANT USAGE ON SCHEMA ops TO toca_service;
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ops.suppliers TO toca_service;
    END IF;
END $$;

-- ── 8. Pin search_path on legacy public ID helpers when present ──────────────

DO $$
DECLARE
    sig TEXT;
    target REGPROCEDURE;
BEGIN
    FOREACH sig IN ARRAY ARRAY['public.generate_id()', 'public.generate_prefix_id(text)'] LOOP
        target := to_regprocedure(sig);
        IF target IS NOT NULL THEN
            EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, extensions', target);
        END IF;
    END LOOP;
END $$;

-- ── 9. Archive legacy NO_ROUTE outbox failures as UNROUTED ───────────────────

UPDATE events.outbox_events
SET status = 'UNROUTED',
    last_error = COALESCE(last_error, 'archived legacy NO_ROUTE')
WHERE status = 'FAILED'
  AND (
      last_error LIKE '%code=312%'
      OR last_error LIKE '%NO_ROUTE%'
      OR last_error LIKE '%unroutable message%'
  );
