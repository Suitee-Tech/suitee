-- Composite tenant-scoped partial indexes for high-traffic queries and
-- ownership-guarded idempotent storage.objects hardening.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ── 1. Composite (tenant_id, ...) partial indexes ────────────────────────────
-- Single-column expression indexes created earlier force scans across all
-- tenants before filtering tenant_id. Leading tenant_id narrows index probes
-- cleanly under RLS and application filters.

CREATE INDEX IF NOT EXISTS idx_crm_brokers_tenant_active
    ON crm.brokers (tenant_id, (metadata->>'Active'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_brokers_tenant_name_lower
    ON crm.brokers (tenant_id, (LOWER(metadata->>'Name')) text_pattern_ops)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_brokers_tenant_email_lower
    ON crm.brokers (tenant_id, (LOWER(metadata->>'Email')) text_pattern_ops)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_status
    ON crm.leads (tenant_id, (metadata->>'Status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_broker
    ON crm.leads (tenant_id, (metadata->>'AssignedBrokerID'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_role
    ON crm.leads (tenant_id, (metadata->>'Role'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_is_client
    ON crm.leads (tenant_id, (metadata->>'IsClient'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_phone
    ON crm.leads (tenant_id, (metadata->>'Phone'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_email_lower
    ON crm.leads (tenant_id, (LOWER(metadata->>'Email')) text_pattern_ops)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_name_lower
    ON crm.leads (tenant_id, (LOWER(metadata->>'Name')) text_pattern_ops)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_account_id
    ON crm.leads (tenant_id, (metadata->>'AccountID'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_expires_at
    ON crm.leads (tenant_id, (metadata->>'ExpiresAt'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_assigned_at
    ON crm.leads (tenant_id, (metadata->>'AssignedAt'))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_deal_deals_tenant_status
    ON deal.deals (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_deals_tenant_type
    ON deal.deals (tenant_id, (metadata->>'type'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_deals_tenant_broker
    ON deal.deals (tenant_id, (metadata->>'broker_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_deal_deals_tenant_property
    ON deal.deals (tenant_id, (metadata->>'property_id'))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_core_properties_tenant_status
    ON core.properties (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_core_properties_tenant_listing_type
    ON core.properties (tenant_id, (metadata->>'listing_type'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_core_properties_tenant_title_lower
    ON core.properties (tenant_id, (LOWER(metadata->>'title')) text_pattern_ops)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_core_properties_tenant_neighborhood
    ON core.properties (tenant_id, (LOWER(metadata#>>'{address,neighborhood}')) text_pattern_ops)
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_core_properties_tenant_city
    ON core.properties (tenant_id, (LOWER(metadata#>>'{address,city}')) text_pattern_ops)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_status
    ON financial.charges (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_customer
    ON financial.charges (tenant_id, (metadata->>'customer_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_customer_party
    ON financial.charges (tenant_id, (metadata->>'tenant_party_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_deal
    ON financial.charges (tenant_id, (metadata->>'deal_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_financial_charges_tenant_due_date
    ON financial.charges (tenant_id, (metadata->>'due_date'))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_calendar_appointments_tenant_agent
    ON calendar.appointments (tenant_id, (metadata->>'agent_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_appointments_tenant_lead
    ON calendar.appointments (tenant_id, (metadata->>'lead_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_appointments_tenant_property
    ON calendar.appointments (tenant_id, (metadata->>'property_id'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_appointments_tenant_status
    ON calendar.appointments (tenant_id, (metadata->>'status'))
    WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_calendar_appointments_tenant_date
    ON calendar.appointments (tenant_id, (metadata->>'date'))
    WHERE deleted_at IS NULL;

-- ── 2. Ownership-guarded idempotent storage.objects policies ──────────────────

DO $$
DECLARE
    storage_objects_owner TEXT;
    bucket TEXT;
    pol TEXT;
    folder_buckets CONSTANT TEXT[] := ARRAY[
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
        FOREACH bucket IN ARRAY folder_buckets LOOP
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
            RAISE NOTICE 'Skipping storage.objects hardening: role "%" lacks privilege', current_user;
    END;
END $$;
