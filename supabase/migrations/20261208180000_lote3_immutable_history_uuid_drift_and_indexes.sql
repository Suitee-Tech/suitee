-- Lote 3 database hardening (P2/P3):
-- 1. Enforce append-only immutability (grants + split RLS + CHECKs + safe FKs)
--    on core.property_price_history and comm.whatsapp_session_events, and
--    delete/truncate protection + CHECKs + split SELECT/INSERT/UPDATE RLS on
--    core.property_owner_history (keeping UPDATE needed by SyncOwners).
-- 2. Align legacy TEXT tenant_id columns to UUID across comm.whatsapp_session_events
--    and all 14 financial.* tables after UUID preflight validation and safe
--    policy drop/recreation.
-- 3. Add CHECK constraints and partial pending/failed indexes on events.outbox_events.
-- 4. Add remaining composite (tenant_id, ...) partial indexes across deal.documents,
--    financial.transactions, crm.leads, deal.deals, and financial.charges.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ── 1. History & audit tables: CHECKs, safe FKs, grants, split RLS ───────────

-- Composite unique key on core.properties so tenant-scoped FKs can enforce
-- tenant boundaries deterministically without a full table rewrite.
CREATE UNIQUE INDEX IF NOT EXISTS uq_core_properties_tenant_id
    ON core.properties (tenant_id, id);

ALTER TABLE core.property_price_history
    DROP CONSTRAINT IF EXISTS chk_property_price_history_new_amount_non_negative,
    DROP CONSTRAINT IF EXISTS chk_property_price_history_prev_amount_non_negative,
    DROP CONSTRAINT IF EXISTS chk_property_price_history_currency_non_blank,
    DROP CONSTRAINT IF EXISTS chk_property_price_history_source_non_blank,
    DROP CONSTRAINT IF EXISTS fk_property_price_history_property;

ALTER TABLE core.property_price_history
    ADD CONSTRAINT chk_property_price_history_new_amount_non_negative
        CHECK (new_amount >= 0) NOT VALID,
    ADD CONSTRAINT chk_property_price_history_prev_amount_non_negative
        CHECK (previous_amount IS NULL OR previous_amount >= 0) NOT VALID,
    ADD CONSTRAINT chk_property_price_history_currency_non_blank
        CHECK (btrim(currency) <> '') NOT VALID,
    ADD CONSTRAINT chk_property_price_history_source_non_blank
        CHECK (btrim(source) <> '') NOT VALID,
    ADD CONSTRAINT fk_property_price_history_property
        FOREIGN KEY (tenant_id, property_id)
        REFERENCES core.properties (tenant_id, id)
        ON DELETE CASCADE
        NOT VALID;

ALTER TABLE core.property_price_history
    VALIDATE CONSTRAINT chk_property_price_history_new_amount_non_negative,
    VALIDATE CONSTRAINT chk_property_price_history_prev_amount_non_negative,
    VALIDATE CONSTRAINT chk_property_price_history_currency_non_blank,
    VALIDATE CONSTRAINT chk_property_price_history_source_non_blank;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM core.property_price_history h
        WHERE NOT EXISTS (
            SELECT 1 FROM core.properties p
            WHERE p.tenant_id = h.tenant_id AND p.id = h.property_id
        )
    ) THEN
        ALTER TABLE core.property_price_history
            VALIDATE CONSTRAINT fk_property_price_history_property;
    END IF;
END $$;

DO $$
DECLARE r TEXT;
BEGIN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE core.property_price_history FROM PUBLIC, anon, authenticated;
    FOREACH r IN ARRAY ARRAY['toca_app', 'toca_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE core.property_price_history FROM %I', r);
            EXECUTE format('GRANT SELECT, INSERT ON TABLE core.property_price_history TO %I', r);
        END IF;
    END LOOP;
END $$;

DROP POLICY IF EXISTS tenant_isolation_all ON core.property_price_history;
DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_price_history;
DROP POLICY IF EXISTS tenant_isolation_select ON core.property_price_history;
DROP POLICY IF EXISTS tenant_isolation_insert ON core.property_price_history;

CREATE POLICY tenant_isolation_select ON core.property_price_history
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

CREATE POLICY tenant_isolation_insert ON core.property_price_history
    FOR INSERT TO authenticated
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

ALTER TABLE core.property_owner_history
    DROP CONSTRAINT IF EXISTS chk_property_owner_history_percentage_range,
    DROP CONSTRAINT IF EXISTS chk_property_owner_history_ended_after_started,
    DROP CONSTRAINT IF EXISTS chk_property_owner_history_reason_non_blank,
    DROP CONSTRAINT IF EXISTS chk_property_owner_history_owner_type_non_blank,
    DROP CONSTRAINT IF EXISTS fk_property_owner_history_property;

ALTER TABLE core.property_owner_history
    ADD CONSTRAINT chk_property_owner_history_percentage_range
        CHECK (percentage IS NULL OR (percentage >= 0 AND percentage <= 100)) NOT VALID,
    ADD CONSTRAINT chk_property_owner_history_ended_after_started
        CHECK (ended_at IS NULL OR ended_at >= started_at) NOT VALID,
    ADD CONSTRAINT chk_property_owner_history_reason_non_blank
        CHECK (btrim(reason) <> '') NOT VALID,
    ADD CONSTRAINT chk_property_owner_history_owner_type_non_blank
        CHECK (btrim(owner_type) <> '') NOT VALID,
    ADD CONSTRAINT fk_property_owner_history_property
        FOREIGN KEY (tenant_id, property_id)
        REFERENCES core.properties (tenant_id, id)
        ON DELETE CASCADE
        NOT VALID;

ALTER TABLE core.property_owner_history
    VALIDATE CONSTRAINT chk_property_owner_history_percentage_range,
    VALIDATE CONSTRAINT chk_property_owner_history_ended_after_started,
    VALIDATE CONSTRAINT chk_property_owner_history_reason_non_blank,
    VALIDATE CONSTRAINT chk_property_owner_history_owner_type_non_blank;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM core.property_owner_history h
        WHERE NOT EXISTS (
            SELECT 1 FROM core.properties p
            WHERE p.tenant_id = h.tenant_id AND p.id = h.property_id
        )
    ) THEN
        ALTER TABLE core.property_owner_history
            VALIDATE CONSTRAINT fk_property_owner_history_property;
    END IF;
END $$;

DO $$
DECLARE r TEXT;
BEGIN
    -- Keep UPDATE on property_owner_history because SyncOwners closes ownership intervals.
    REVOKE DELETE, TRUNCATE ON TABLE core.property_owner_history FROM PUBLIC, anon, authenticated;
    FOREACH r IN ARRAY ARRAY['toca_app', 'toca_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE core.property_owner_history FROM %I', r);
            EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE core.property_owner_history TO %I', r);
        END IF;
    END LOOP;
END $$;

DROP POLICY IF EXISTS tenant_isolation_all ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_select ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_insert ON core.property_owner_history;
DROP POLICY IF EXISTS tenant_isolation_update ON core.property_owner_history;

CREATE POLICY tenant_isolation_select ON core.property_owner_history
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

CREATE POLICY tenant_isolation_insert ON core.property_owner_history
    FOR INSERT TO authenticated
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

CREATE POLICY tenant_isolation_update ON core.property_owner_history
    FOR UPDATE TO authenticated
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

-- Append-only guarantees on comm.whatsapp_session_events (no FK to
-- whatsapp_sessions because OpenWAService.DeleteSession deletes session first).
ALTER TABLE comm.whatsapp_session_events
    DROP CONSTRAINT IF EXISTS chk_whatsapp_session_events_type,
    DROP CONSTRAINT IF EXISTS chk_whatsapp_session_events_session_id_non_blank;

ALTER TABLE comm.whatsapp_session_events
    ADD CONSTRAINT chk_whatsapp_session_events_type
        CHECK (event_type IN ('connected', 'disconnected', 'qr_generated', 'failed', 'deleted', 'starting')) NOT VALID,
    ADD CONSTRAINT chk_whatsapp_session_events_session_id_non_blank
        CHECK (btrim(session_id) <> '') NOT VALID;

ALTER TABLE comm.whatsapp_session_events
    VALIDATE CONSTRAINT chk_whatsapp_session_events_type,
    VALIDATE CONSTRAINT chk_whatsapp_session_events_session_id_non_blank;

DO $$
DECLARE r TEXT;
BEGIN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE comm.whatsapp_session_events FROM PUBLIC, anon, authenticated;
    FOREACH r IN ARRAY ARRAY['toca_app', 'toca_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE comm.whatsapp_session_events FROM %I', r);
            EXECUTE format('GRANT SELECT, INSERT ON TABLE comm.whatsapp_session_events TO %I', r);
        END IF;
    END LOOP;
END $$;

-- ── 2. Migrate legacy TEXT tenant_id columns -> UUID ─────────────────────────

DO $tenant_uuid_migration$
DECLARE
    tbl RECORD;
    pol RECORD;
    bad_count BIGINT;
    col_type OID;
    uuid_regex CONSTANT TEXT := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
    FOR tbl IN
        SELECT * FROM (VALUES
            ('comm', 'whatsapp_session_events'),
            ('financial', 'partner_royalties'),
            ('financial', 'payout_orders'),
            ('financial', 'platform_subscriptions'),
            ('financial', 'reminder_rules'),
            ('financial', 'rentals'),
            ('financial', 'sale_billing_plan'),
            ('financial', 'sale_billing_plan_drafts'),
            ('financial', 'tenant_commission_rules'),
            ('financial', 'tenant_financial_settings'),
            ('financial', 'utility_accounts'),
            ('financial', 'withdrawals'),
            ('financial', 'tax_obligations'),
            ('financial', 'broker_advances'),
            ('financial', 'collection_agreements')
        ) AS t(schema_name, table_name)
    LOOP
        SELECT a.atttypid
        INTO col_type
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = tbl.schema_name
          AND c.relname = tbl.table_name
          AND a.attname = 'tenant_id'
          AND a.attnum > 0
          AND NOT a.attisdropped;

        IF col_type IS NULL OR col_type = 'uuid'::regtype::oid THEN
            CONTINUE;
        END IF;

        EXECUTE format(
            'SELECT COUNT(*) FROM %I.%I WHERE tenant_id IS NOT NULL AND btrim(tenant_id::text) !~ %L',
            tbl.schema_name,
            tbl.table_name,
            uuid_regex
        ) INTO bad_count;

        IF bad_count > 0 THEN
            RAISE EXCEPTION 'Cannot migrate %.%.tenant_id to uuid: % invalid non-UUID row(s) present',
                tbl.schema_name, tbl.table_name, bad_count;
        END IF;

        FOR pol IN
            SELECT policyname
            FROM pg_policies
            WHERE schemaname = tbl.schema_name AND tablename = tbl.table_name
        LOOP
            EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, tbl.schema_name, tbl.table_name);
        END LOOP;

        EXECUTE format(
            'ALTER TABLE %I.%I ALTER COLUMN tenant_id TYPE UUID USING NULLIF(btrim(tenant_id::text), '''')::uuid',
            tbl.schema_name,
            tbl.table_name
        );
    END LOOP;
END
$tenant_uuid_migration$;

-- Recreate initplan UUID RLS policies on all 15 migrated tables.
DROP POLICY IF EXISTS tenant_isolation_select ON comm.whatsapp_session_events;
DROP POLICY IF EXISTS tenant_isolation_insert ON comm.whatsapp_session_events;
DROP POLICY IF EXISTS tenant_isolation_all ON comm.whatsapp_session_events;
DROP POLICY IF EXISTS tenant_isolation_modify ON comm.whatsapp_session_events;
CREATE POLICY tenant_isolation_select ON comm.whatsapp_session_events
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );
CREATE POLICY tenant_isolation_insert ON comm.whatsapp_session_events
    FOR INSERT TO authenticated
    WITH CHECK (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

-- platform_subscriptions stays SELECT-only for authenticated (billing ledger protection).
DROP POLICY IF EXISTS tenant_isolation_select ON financial.platform_subscriptions;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.platform_subscriptions;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.platform_subscriptions;
CREATE POLICY tenant_isolation_select ON financial.platform_subscriptions
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            (SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_select ON financial.partner_royalties;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.partner_royalties;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.partner_royalties;
CREATE POLICY tenant_isolation_all ON financial.partner_royalties
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.payout_orders;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.payout_orders;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.payout_orders;
CREATE POLICY tenant_isolation_all ON financial.payout_orders
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.reminder_rules;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.reminder_rules;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.reminder_rules;
CREATE POLICY tenant_isolation_all ON financial.reminder_rules
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.rentals;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.rentals;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.rentals;
CREATE POLICY tenant_isolation_all ON financial.rentals
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.sale_billing_plan;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.sale_billing_plan;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.sale_billing_plan;
CREATE POLICY tenant_isolation_all ON financial.sale_billing_plan
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.sale_billing_plan_drafts;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.sale_billing_plan_drafts;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.sale_billing_plan_drafts;
CREATE POLICY tenant_isolation_all ON financial.sale_billing_plan_drafts
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.tenant_commission_rules;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.tenant_commission_rules;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.tenant_commission_rules;
CREATE POLICY tenant_isolation_all ON financial.tenant_commission_rules
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.tenant_financial_settings;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.tenant_financial_settings;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.tenant_financial_settings;
CREATE POLICY tenant_isolation_all ON financial.tenant_financial_settings
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.utility_accounts;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.utility_accounts;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.utility_accounts;
CREATE POLICY tenant_isolation_all ON financial.utility_accounts
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.withdrawals;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.withdrawals;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.withdrawals;
CREATE POLICY tenant_isolation_all ON financial.withdrawals
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.tax_obligations;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.tax_obligations;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.tax_obligations;
CREATE POLICY tenant_isolation_all ON financial.tax_obligations
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.broker_advances;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.broker_advances;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.broker_advances;
CREATE POLICY tenant_isolation_all ON financial.broker_advances
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_select ON financial.collection_agreements;
DROP POLICY IF EXISTS tenant_isolation_modify ON financial.collection_agreements;
DROP POLICY IF EXISTS tenant_isolation_all ON financial.collection_agreements;
CREATE POLICY tenant_isolation_all ON financial.collection_agreements
    FOR ALL TO authenticated
    USING (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid)
    WITH CHECK (tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid);

-- ── 3. events.outbox_events CHECK constraints & partial indexes ──────────────

ALTER TABLE events.outbox_events
    DROP CONSTRAINT IF EXISTS chk_outbox_events_status,
    DROP CONSTRAINT IF EXISTS chk_outbox_events_attempts_non_negative,
    DROP CONSTRAINT IF EXISTS chk_outbox_events_event_name_non_blank;

ALTER TABLE events.outbox_events
    ADD CONSTRAINT chk_outbox_events_status
        CHECK (status IN ('PENDING', 'PUBLISHED', 'UNROUTED', 'FAILED')) NOT VALID,
    ADD CONSTRAINT chk_outbox_events_attempts_non_negative
        CHECK (attempts >= 0) NOT VALID,
    ADD CONSTRAINT chk_outbox_events_event_name_non_blank
        CHECK (btrim(event_name) <> '') NOT VALID;

ALTER TABLE events.outbox_events
    VALIDATE CONSTRAINT chk_outbox_events_status,
    VALIDATE CONSTRAINT chk_outbox_events_attempts_non_negative,
    VALIDATE CONSTRAINT chk_outbox_events_event_name_non_blank;

CREATE INDEX IF NOT EXISTS idx_outbox_events_pending_created_at
    ON events.outbox_events (created_at)
    WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_outbox_events_failed_created_at
    ON events.outbox_events (created_at DESC)
    WHERE status = 'FAILED';

-- ── 4. Remaining composite (tenant_id, ...) partial indexes ──────────────────

CREATE INDEX IF NOT EXISTS idx_deal_documents_tenant_contract
    ON deal.documents (tenant_id, (metadata->>'contract_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_documents_tenant_entity
    ON deal.documents (tenant_id, (metadata->>'entity_type'), (metadata->>'entity_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_documents_tenant_category
    ON deal.documents (tenant_id, (metadata->>'category'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_documents_tenant_status
    ON deal.documents (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_documents_tenant_name_lower
    ON deal.documents (tenant_id, (LOWER(metadata->>'name')) text_pattern_ops)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_contract
    ON financial.transactions (tenant_id, (metadata->>'contract_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_status
    ON financial.transactions (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_type
    ON financial.transactions (tenant_id, (metadata->>'type'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_category
    ON financial.transactions (tenant_id, (metadata->>'category'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_deal
    ON financial.transactions (tenant_id, (metadata->>'deal_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_transactions_tenant_operation
    ON financial.transactions (tenant_id, (metadata->>'operation_id'))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_display_id
    ON crm.leads (tenant_id, (metadata->>'DisplayID'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_source
    ON crm.leads (tenant_id, (metadata->>'Source'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_last_interaction
    ON crm.leads (tenant_id, (metadata->>'LastInteraction'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_captacao
    ON crm.leads (tenant_id, (metadata->>'CaptacaoPropertyID'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_interest_type
    ON crm.leads (tenant_id, (metadata#>>'{PropertyInterest,type}'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_interest_location
    ON crm.leads (tenant_id, (LOWER(metadata#>>'{PropertyInterest,preferred_location}')) text_pattern_ops)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_deal_deals_tenant_value
    ON deal.deals (tenant_id, ((metadata->>'value')::numeric))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_amount
    ON financial.charges (tenant_id, ((metadata->>'amount')::numeric))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_total_amount
    ON financial.charges (tenant_id, ((metadata->>'total_amount')::numeric))
    WHERE deleted_at IS NULL;
