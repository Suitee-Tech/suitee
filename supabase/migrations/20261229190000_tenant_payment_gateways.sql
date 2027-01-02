-- Multi-tenant Payment Gateways (v3.0 — Fase 1)
--
-- Substitui gradualmente a configuração global por env (PAYMENT_GATEWAY_*)
-- por configuração criptografada por imobiliária (tenant_id UUID), mantendo
-- o domínio SaaS (platform_subscriptions / AbacatePay) totalmente separado.
--
-- Segurança:
--   - api_key_enc, webhook_secret_enc e webhook_key_enc usam envelope v2
--     AES-256-GCM com key_version embutido + AAD (pkg/crypto).
--   - Lookup de webhook é feito por webhook_key_hash (SHA-256), nunca plaintext.
--   - RLS + FORCE ROW LEVEL SECURITY + REVOKE ALL para PUBLIC/anon/authenticated/
--     toca_app/suitee_app; leitura de segredos e mutações ocorrem exclusivamente
--     via ServicePool (toca_service / suitee_service / service_role).
--   - Cobranças sandbox (is_sandbox = true) são fisicamente marcadas e imutáveis.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

-- ── 1. Funções auxiliares de schema ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION financial.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, financial
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION financial.block_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, financial
AS $$
BEGIN
    RAISE EXCEPTION 'table %.% is append-only and cannot be modified or deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME
        USING ERRCODE = '55000';
END;
$$;

CREATE OR REPLACE FUNCTION financial.block_is_sandbox_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, financial
AS $$
BEGIN
    IF NEW.is_sandbox IS DISTINCT FROM OLD.is_sandbox THEN
        RAISE EXCEPTION 'financial.charges.is_sandbox is immutable once created'
            USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END;
$$;

-- ── 2. financial.tenant_payment_gateways ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS financial.tenant_payment_gateways (
    id                                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id                            uuid NOT NULL,
    provider                             text NOT NULL CHECK (provider IN ('asaas', 'abacatepay', 'stripe', 'pagarme', 'mercadopago', 'generic', 'sandbox')),
    environment                          text NOT NULL CHECK (environment IN ('sandbox', 'production')),
    status                               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'webhook_only', 'disabled')),
    is_default                           boolean NOT NULL DEFAULT false,
    webhook_key_hash                     text NOT NULL CHECK (webhook_key_hash ~ '^[0-9a-f]{64}$'),
    webhook_key_enc                      text,
    webhook_key_last6                    text,
    previous_webhook_key_hash            text CHECK (previous_webhook_key_hash IS NULL OR previous_webhook_key_hash ~ '^[0-9a-f]{64}$'),
    previous_webhook_key_expires_at      timestamptz,
    api_key_enc                          text,
    api_key_last4                        text,
    webhook_secret_enc                   text,
    has_webhook_secret                   boolean GENERATED ALWAYS AS (webhook_secret_enc IS NOT NULL AND btrim(webhook_secret_enc) <> '') STORED,
    webhook_header                       text,
    webhook_sig_encoding                 text NOT NULL DEFAULT 'hex' CHECK (webhook_sig_encoding IN ('hex', 'base64')),
    webhook_sig_algo                     text NOT NULL DEFAULT 'sha256' CHECK (webhook_sig_algo IN ('sha256', 'sha1')),
    allowed_ips                          cidr[] NOT NULL DEFAULT '{}',
    enabled_methods                      text[] NOT NULL DEFAULT '{}',
    gateway_fee_bearer                   text NOT NULL DEFAULT 'agency' CHECK (gateway_fee_bearer IN ('agency', 'owner', 'payer')),
    settlement_release_policy            text NOT NULL DEFAULT 'on_received' CHECK (settlement_release_policy IN ('on_received', 'on_confirmed')),
    auto_cancel_on_manual_pay            boolean NOT NULL DEFAULT true,
    auto_cancel_on_edit                  boolean NOT NULL DEFAULT true,
    base_url_override                    text,
    success_url                          text,
    cancel_url                           text,
    key_version                          int NOT NULL DEFAULT 1 CHECK (key_version >= 1),
    revision                             int NOT NULL DEFAULT 1 CHECK (revision >= 1),
    sandbox_allowed                      boolean NOT NULL DEFAULT true,
    last_tested_at                       timestamptz,
    last_test_ok                         boolean,
    last_test_error                      text,
    sandbox_validated_at                 timestamptz,
    duplicate_test_passed_at             timestamptz,
    invalid_sig_test_passed_at           timestamptz,
    last_simulated_at                    timestamptz,
    last_webhook_at                      timestamptz,
    last_webhook_status                  text,
    production_checklist_override_by     text,
    production_checklist_override_at     timestamptz,
    production_checklist_override_reason text,
    lgpd_dpa_accepted_at                 timestamptz,
    intl_transfer_ack_at                 timestamptz,
    tos_version                          text,
    created_by                           text,
    updated_by                           text,
    created_at                           timestamptz NOT NULL DEFAULT now(),
    updated_at                           timestamptz NOT NULL DEFAULT now(),
    deleted_at                           timestamptz,
    CONSTRAINT uq_tpg_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT chk_prod_not_sandbox_provider CHECK (provider <> 'sandbox' OR environment = 'sandbox'),
    CONSTRAINT chk_active_requires_secret CHECK (
        status NOT IN ('active', 'webhook_only')
        OR (provider = 'generic' AND environment = 'sandbox')
        OR (webhook_secret_enc IS NOT NULL AND btrim(webhook_secret_enc) <> '')
    ),
    CONSTRAINT chk_active_psp_requires_api_key CHECK (
        status <> 'active'
        OR provider IN ('generic', 'sandbox')
        OR (api_key_enc IS NOT NULL AND btrim(api_key_enc) <> '')
    ),
    CONSTRAINT chk_api_key_last4_consistency CHECK ((api_key_enc IS NULL) = (api_key_last4 IS NULL)),
    CONSTRAINT chk_default_must_be_active CHECK (NOT is_default OR status = 'active'),
    CONSTRAINT chk_prev_webhook_differs_current CHECK (previous_webhook_key_hash IS NULL OR previous_webhook_key_hash <> webhook_key_hash),
    CONSTRAINT chk_prev_webhook_expiry CHECK (
        (previous_webhook_key_hash IS NULL AND previous_webhook_key_expires_at IS NULL)
        OR (previous_webhook_key_hash IS NOT NULL AND previous_webhook_key_expires_at IS NOT NULL)
    ),
    CONSTRAINT chk_prev_webhook_max_grace CHECK (
        previous_webhook_key_expires_at IS NULL
        OR previous_webhook_key_expires_at <= updated_at + interval '73 hours'
    ),
    CONSTRAINT chk_sha1_only_pagarme CHECK (webhook_sig_algo <> 'sha1' OR provider = 'pagarme'),
    CONSTRAINT chk_override_reason CHECK (
        production_checklist_override_at IS NULL
        OR (production_checklist_override_reason IS NOT NULL AND length(btrim(production_checklist_override_reason)) >= 15)
    )
);

-- Índices parciais (permite recriação após soft delete)
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_gw_provider_env_active
    ON financial.tenant_payment_gateways (tenant_id, provider, environment)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_payment_gateways_default_per_env
    ON financial.tenant_payment_gateways (tenant_id, environment)
    WHERE is_default = true AND status = 'active' AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tpg_webhook_key_hash_active
    ON financial.tenant_payment_gateways (webhook_key_hash)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tpg_prev_webhook_key_hash_active
    ON financial.tenant_payment_gateways (previous_webhook_key_hash)
    WHERE previous_webhook_key_hash IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tenant_payment_gateways_tenant
    ON financial.tenant_payment_gateways (tenant_id)
    WHERE deleted_at IS NULL;

-- Impede colisão cross-column entre webhook_key_hash e previous_webhook_key_hash de linhas distintas
CREATE OR REPLACE FUNCTION financial.guard_webhook_key_cross_collision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, financial
AS $$
BEGIN
    IF NEW.deleted_at IS NULL THEN
        IF EXISTS (
            SELECT 1 FROM financial.tenant_payment_gateways t
            WHERE t.id <> NEW.id
              AND t.deleted_at IS NULL
              AND (
                  t.previous_webhook_key_hash = NEW.webhook_key_hash
                  OR (NEW.previous_webhook_key_hash IS NOT NULL AND t.webhook_key_hash = NEW.previous_webhook_key_hash)
              )
        ) THEN
            RAISE EXCEPTION 'webhook_key_hash collides with another active or previous webhook key'
                USING ERRCODE = '23505';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tpg_updated_at ON financial.tenant_payment_gateways;
CREATE TRIGGER trg_tpg_updated_at
    BEFORE UPDATE ON financial.tenant_payment_gateways
    FOR EACH ROW EXECUTE FUNCTION financial.set_updated_at();

DROP TRIGGER IF EXISTS trg_tpg_webhook_key_cross_collision ON financial.tenant_payment_gateways;
CREATE TRIGGER trg_tpg_webhook_key_cross_collision
    BEFORE INSERT OR UPDATE OF webhook_key_hash, previous_webhook_key_hash, deleted_at
    ON financial.tenant_payment_gateways
    FOR EACH ROW EXECUTE FUNCTION financial.guard_webhook_key_cross_collision();

-- ── 3. financial.payment_gateway_credential_rotations (append-only) ──────────

CREATE TABLE IF NOT EXISTS financial.payment_gateway_credential_rotations (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL,
    gateway_config_id uuid NOT NULL,
    revision          int NOT NULL CHECK (revision >= 1),
    change_type       text NOT NULL CHECK (change_type IN (
        'created', 'credentials_updated', 'key_version_rotated',
        'webhook_key_rotated', 'activated', 'moved_to_webhook_only', 'disabled', 'deleted',
        'policy_updated', 'production_override'
    )),
    key_version       int NOT NULL CHECK (key_version >= 1),
    api_key_last4     text,
    actor_id          text NOT NULL CHECK (btrim(actor_id) <> ''),
    step_up_verified  boolean NOT NULL DEFAULT false,
    note              text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_pg_rotations_gw
        FOREIGN KEY (tenant_id, gateway_config_id)
        REFERENCES financial.tenant_payment_gateways (tenant_id, id)
        ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_pg_cred_rotations_tenant
    ON financial.payment_gateway_credential_rotations (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pg_rotations_gw
    ON financial.payment_gateway_credential_rotations (tenant_id, gateway_config_id);

DROP TRIGGER IF EXISTS trg_pg_rotations_immutable ON financial.payment_gateway_credential_rotations;
CREATE TRIGGER trg_pg_rotations_immutable
    BEFORE UPDATE OR DELETE ON financial.payment_gateway_credential_rotations
    FOR EACH ROW EXECUTE FUNCTION financial.block_immutable_mutation();

-- ── 4. financial.payment_webhook_events ──────────────────────────────────────

CREATE TABLE IF NOT EXISTS financial.payment_webhook_events (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           uuid NOT NULL,
    gateway_config_id   uuid,
    provider            text NOT NULL,
    environment         text NOT NULL CHECK (environment IN ('sandbox', 'production')),
    external_event_id   text CHECK (external_event_id IS NULL OR btrim(external_event_id) <> ''),
    external_id         text,
    charge_id           uuid,
    event_type          text NOT NULL,
    payment_method_used text,
    amount_cents        bigint CHECK (amount_cents IS NULL OR amount_cents >= 0),
    gateway_fee_cents   bigint CHECK (gateway_fee_cents IS NULL OR gateway_fee_cents >= 0),
    status              text NOT NULL CHECK (status IN (
        'received', 'processing', 'processed', 'duplicate', 'ignored',
        'error', 'signature_invalid', 'ip_blocked',
        'tenant_mismatch', 'environment_mismatch', 'amount_mismatch'
    )),
    http_status         int NOT NULL,
    source_ip           text,
    error_code          text,
    error_msg           text,
    is_simulated        boolean NOT NULL DEFAULT false,
    attempt_count       int NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
    lease_expires_at    timestamptz,
    reprocessed_from_id uuid,
    payload_sanitized   jsonb CHECK (payload_sanitized IS NULL OR octet_length(payload_sanitized::text) <= 4096),
    received_at         timestamptz NOT NULL DEFAULT now(),
    processed_at        timestamptz,
    CONSTRAINT uq_pwe_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_pwe_gw
        FOREIGN KEY (tenant_id, gateway_config_id)
        REFERENCES financial.tenant_payment_gateways (tenant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_pwe_reprocessed_from
        FOREIGN KEY (tenant_id, reprocessed_from_id)
        REFERENCES financial.payment_webhook_events (tenant_id, id)
        ON DELETE RESTRICT
);

-- Claim atômico: impede corrida entre múltiplas réplicas e colisão sandbox × produção
CREATE UNIQUE INDEX IF NOT EXISTS uq_pwe_claim
    ON financial.payment_webhook_events (tenant_id, provider, environment, is_simulated, external_event_id)
    WHERE external_event_id IS NOT NULL
      AND status IN ('received', 'processing', 'processed', 'ignored', 'amount_mismatch');

-- Fallback dedup quando provedor omite external_event_id
CREATE UNIQUE INDEX IF NOT EXISTS uq_pwe_fallback_payment_claim
    ON financial.payment_webhook_events (tenant_id, provider, environment, is_simulated, external_id, event_type)
    WHERE external_event_id IS NULL
      AND external_id IS NOT NULL
      AND btrim(external_id) <> ''
      AND event_type IN ('payment.confirmed', 'payment.refunded')
      AND status IN ('received', 'processing', 'processed', 'amount_mismatch');

-- Índices de cursor determinístico (received_at DESC, id DESC) e purge
CREATE INDEX IF NOT EXISTS idx_pwe_tenant_received_id
    ON financial.payment_webhook_events (tenant_id, received_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_pwe_tenant_status_received_id
    ON financial.payment_webhook_events (tenant_id, status, received_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_pwe_tenant_charge
    ON financial.payment_webhook_events (tenant_id, charge_id)
    WHERE charge_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pwe_gw
    ON financial.payment_webhook_events (tenant_id, gateway_config_id)
    WHERE gateway_config_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pwe_purge_simulated
    ON financial.payment_webhook_events (received_at)
    WHERE is_simulated = true;

CREATE INDEX IF NOT EXISTS idx_pwe_purge_short_retention
    ON financial.payment_webhook_events (received_at)
    WHERE status IN ('ignored', 'signature_invalid', 'ip_blocked');

-- ── 5. financial.payment_gateway_customers ───────────────────────────────────

CREATE TABLE IF NOT EXISTS financial.payment_gateway_customers (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id            uuid NOT NULL,
    gateway_config_id    uuid NOT NULL,
    crm_lead_id          uuid NOT NULL,
    external_customer_id text NOT NULL CHECK (btrim(external_customer_id) <> ''),
    doc_hash             text CHECK (doc_hash IS NULL OR doc_hash ~ '^[0-9a-f]{64}$'), -- HMAC-SHA256 com pepper secreto
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_pg_customers_gw
        FOREIGN KEY (tenant_id, gateway_config_id)
        REFERENCES financial.tenant_payment_gateways (tenant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT uq_pg_customers_lead UNIQUE (gateway_config_id, crm_lead_id),
    CONSTRAINT uq_pg_customers_external UNIQUE (gateway_config_id, external_customer_id)
);

CREATE INDEX IF NOT EXISTS idx_pg_customers_tenant
    ON financial.payment_gateway_customers (tenant_id, gateway_config_id);

DROP TRIGGER IF EXISTS trg_pg_customers_updated_at ON financial.payment_gateway_customers;
CREATE TRIGGER trg_pg_customers_updated_at
    BEFORE UPDATE ON financial.payment_gateway_customers
    FOR EACH ROW EXECUTE FUNCTION financial.set_updated_at();

-- ── 6. Alteração segura em financial.charges (antes das FKs abaixo) ──────────

-- Garante existência de UNIQUE (tenant_id, id) para FK composta (idempotente)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'financial.charges'::regclass
          AND conname = 'uq_finance_charges_tenant_id_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'financial'
          AND tablename = 'charges'
          AND indexname = 'uq_finance_charges_tenant_id_id'
    ) THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT uq_finance_charges_tenant_id_id UNIQUE (tenant_id, id);
    END IF;
END $$;

ALTER TABLE financial.charges
    ADD COLUMN IF NOT EXISTS is_sandbox               boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS gateway_config_id        uuid,
    ADD COLUMN IF NOT EXISTS settlement_status        text NOT NULL DEFAULT 'not_applicable',
    ADD COLUMN IF NOT EXISTS expected_settlement_date date,
    ADD COLUMN IF NOT EXISTS settled_at               timestamptz,
    ADD COLUMN IF NOT EXISTS gateway_fee_cents        bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS anticipation_fee_cents   bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS chargeback_fee_cents     bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS gateway_net_cents        bigint,
    ADD COLUMN IF NOT EXISTS stale_payment_link       boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS version                  bigint NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS payment_link_state       text NOT NULL DEFAULT 'none',
    ADD COLUMN IF NOT EXISTS payment_link_attempt_id  text,
    ADD COLUMN IF NOT EXISTS payment_link_lease_until timestamptz,
    ADD COLUMN IF NOT EXISTS payment_link_revision    int NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS psp_session_id           text,
    ADD COLUMN IF NOT EXISTS psp_payment_intent_id    text,
    ADD COLUMN IF NOT EXISTS psp_order_id             text,
    ADD COLUMN IF NOT EXISTS psp_charge_id            text;

-- Backfill seguro de eventuais cobranças sandbox já existentes no metadata
UPDATE financial.charges
   SET is_sandbox = true
 WHERE is_sandbox = false
   AND (
       COALESCE((metadata->>'is_sandbox')::boolean, false) = true
       OR LOWER(COALESCE(metadata->>'payment_provider', '')) = 'sandbox'
   );

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_charges_settlement_status') THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT chk_charges_settlement_status
                CHECK (settlement_status IN (
                    'not_applicable', 'awaiting_settlement', 'settled',
                    'double_payment_review', 'cancelled_charge_paid_review', 'refund_review_required'
                )) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_charges_gateway_fees_non_negative') THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT chk_charges_gateway_fees_non_negative
                CHECK (
                    gateway_fee_cents >= 0
                    AND anticipation_fee_cents >= 0
                    AND chargeback_fee_cents >= 0
                    AND (gateway_net_cents IS NULL OR gateway_net_cents >= 0)
                ) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_charges_payment_link_state') THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT chk_charges_payment_link_state
                CHECK (payment_link_state IN ('none', 'generating', 'active', 'expired', 'stale', 'cancelling')) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_charges_version_positive') THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT chk_charges_version_positive CHECK (version >= 1) NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_financial_charges_gw') THEN
        ALTER TABLE financial.charges
            ADD CONSTRAINT fk_financial_charges_gw
                FOREIGN KEY (tenant_id, gateway_config_id)
                REFERENCES financial.tenant_payment_gateways (tenant_id, id)
                ON DELETE RESTRICT NOT VALID;
    END IF;
END $$;

ALTER TABLE financial.charges VALIDATE CONSTRAINT chk_charges_settlement_status;
ALTER TABLE financial.charges VALIDATE CONSTRAINT chk_charges_gateway_fees_non_negative;
ALTER TABLE financial.charges VALIDATE CONSTRAINT chk_charges_payment_link_state;
ALTER TABLE financial.charges VALIDATE CONSTRAINT chk_charges_version_positive;
ALTER TABLE financial.charges VALIDATE CONSTRAINT fk_financial_charges_gw;

CREATE INDEX IF NOT EXISTS idx_financial_charges_live_tenant
    ON financial.charges (tenant_id, created_at DESC)
    WHERE deleted_at IS NULL AND is_sandbox = false;

CREATE INDEX IF NOT EXISTS idx_financial_charges_open_by_gw
    ON financial.charges (tenant_id, gateway_config_id)
    WHERE deleted_at IS NULL AND gateway_config_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_charges_block_is_sandbox_change ON financial.charges;
CREATE TRIGGER trg_charges_block_is_sandbox_change
    BEFORE UPDATE OF is_sandbox ON financial.charges
    FOR EACH ROW EXECUTE FUNCTION financial.block_is_sandbox_change();

-- ── 7. financial.payment_gateway_pending_actions (outbox de cancelamento) ────

CREATE TABLE IF NOT EXISTS financial.payment_gateway_pending_actions (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id         uuid NOT NULL,
    gateway_config_id uuid NOT NULL,
    charge_id         uuid NOT NULL,
    external_id       text NOT NULL CHECK (btrim(external_id) <> ''),
    action            text NOT NULL CHECK (action IN ('cancel_payment_link')),
    status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed_permanent')),
    attempts          int NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
    max_attempts      int NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
    locked_by         text,
    lease_expires_at  timestamptz,
    last_error        text,
    next_retry_at     timestamptz NOT NULL DEFAULT now(),
    completed_at      timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_pg_pending_actions_gw
        FOREIGN KEY (tenant_id, gateway_config_id)
        REFERENCES financial.tenant_payment_gateways (tenant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_pg_pending_actions_charge
        FOREIGN KEY (tenant_id, charge_id)
        REFERENCES financial.charges (tenant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT chk_pg_pending_actions_attempts_le_max CHECK (attempts <= max_attempts),
    CONSTRAINT chk_pg_pending_actions_completed_at CHECK (status <> 'completed' OR completed_at IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pg_pending_actions_open
    ON financial.payment_gateway_pending_actions (tenant_id, gateway_config_id, external_id, action)
    WHERE status IN ('pending', 'processing');

CREATE INDEX IF NOT EXISTS idx_pg_pending_actions_due
    ON financial.payment_gateway_pending_actions (next_retry_at, id)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_pg_pending_actions_stale_lock
    ON financial.payment_gateway_pending_actions (lease_expires_at)
    WHERE status = 'processing';

DROP TRIGGER IF EXISTS trg_pg_pending_actions_updated_at ON financial.payment_gateway_pending_actions;
CREATE TRIGGER trg_pg_pending_actions_updated_at
    BEFORE UPDATE ON financial.payment_gateway_pending_actions
    FOR EACH ROW EXECUTE FUNCTION financial.set_updated_at();

-- ── 8. financial.payment_link_batch_jobs + items (lote assíncrono 202) ───────

CREATE TABLE IF NOT EXISTS financial.payment_link_batch_jobs (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL,
    status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'completed_with_errors', 'failed')),
    total       int NOT NULL DEFAULT 0 CHECK (total >= 0),
    succeeded   int NOT NULL DEFAULT 0 CHECK (succeeded >= 0),
    failed      int NOT NULL DEFAULT 0 CHECK (failed >= 0),
    created_by  text NOT NULL CHECK (btrim(created_by) <> ''),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_plbj_tenant_id_id UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_plbj_tenant_created
    ON financial.payment_link_batch_jobs (tenant_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_plbj_updated_at ON financial.payment_link_batch_jobs;
CREATE TRIGGER trg_plbj_updated_at
    BEFORE UPDATE ON financial.payment_link_batch_jobs
    FOR EACH ROW EXECUTE FUNCTION financial.set_updated_at();

CREATE TABLE IF NOT EXISTS financial.payment_link_batch_items (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id        uuid NOT NULL,
    job_id           uuid NOT NULL,
    charge_id        uuid NOT NULL,
    status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'succeeded', 'failed')),
    attempts         int NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
    locked_by        text,
    lease_expires_at timestamptz,
    last_error       text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_plbi_job
        FOREIGN KEY (tenant_id, job_id)
        REFERENCES financial.payment_link_batch_jobs (tenant_id, id)
        ON DELETE CASCADE,
    CONSTRAINT fk_plbi_charge
        FOREIGN KEY (tenant_id, charge_id)
        REFERENCES financial.charges (tenant_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT uq_plbi_job_charge UNIQUE (job_id, charge_id)
);

CREATE INDEX IF NOT EXISTS idx_plbi_due
    ON financial.payment_link_batch_items (status, lease_expires_at, created_at)
    WHERE status IN ('pending', 'processing');

DROP TRIGGER IF EXISTS trg_plbi_updated_at ON financial.payment_link_batch_items;
CREATE TRIGGER trg_plbi_updated_at
    BEFORE UPDATE ON financial.payment_link_batch_items
    FOR EACH ROW EXECUTE FUNCTION financial.set_updated_at();

-- ── 9. RLS, FORCE RLS, Policies (initplan) e Grants mínimos ──────────────────

ALTER TABLE financial.tenant_payment_gateways ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.tenant_payment_gateways FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_credential_rotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_credential_rotations FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_webhook_events FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_customers FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_pending_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_gateway_pending_actions FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_link_batch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_link_batch_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_link_batch_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial.payment_link_batch_items FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_select ON financial.tenant_payment_gateways;
CREATE POLICY tenant_isolation_select ON financial.tenant_payment_gateways
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid
        AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'functional_role', '') <> 'cliente'
    );

DROP POLICY IF EXISTS tenant_isolation_select ON financial.payment_gateway_credential_rotations;
CREATE POLICY tenant_isolation_select ON financial.payment_gateway_credential_rotations
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid
        AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'functional_role', '') <> 'cliente'
    );

DROP POLICY IF EXISTS tenant_isolation_select ON financial.payment_webhook_events;
CREATE POLICY tenant_isolation_select ON financial.payment_webhook_events
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'tenant_id', '')::uuid
        AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'functional_role', '') <> 'cliente'
    );

DROP POLICY IF EXISTS service_only ON financial.payment_gateway_customers;
CREATE POLICY service_only ON financial.payment_gateway_customers
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_only ON financial.payment_gateway_pending_actions;
CREATE POLICY service_only ON financial.payment_gateway_pending_actions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_only ON financial.payment_link_batch_jobs;
CREATE POLICY service_only ON financial.payment_link_batch_jobs
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_only ON financial.payment_link_batch_items;
CREATE POLICY service_only ON financial.payment_link_batch_items
    FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE
    financial.tenant_payment_gateways,
    financial.payment_gateway_credential_rotations,
    financial.payment_webhook_events,
    financial.payment_gateway_customers,
    financial.payment_gateway_pending_actions,
    financial.payment_link_batch_jobs,
    financial.payment_link_batch_items
FROM PUBLIC, anon, authenticated;

DO $$
DECLARE r TEXT;
BEGIN
    FOREACH r IN ARRAY ARRAY['toca_app', 'suitee_app'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'REVOKE ALL ON TABLE financial.tenant_payment_gateways, financial.payment_gateway_credential_rotations, financial.payment_webhook_events, financial.payment_gateway_customers, financial.payment_gateway_pending_actions, financial.payment_link_batch_jobs, financial.payment_link_batch_items FROM %I',
                r
            );
        END IF;
    END LOOP;

    -- Column-level SELECT em tenant_payment_gateways (nunca expõe *_enc nem webhook_key_hash)
    GRANT SELECT (
        id, tenant_id, provider, environment, status, is_default,
        webhook_key_last6, previous_webhook_key_expires_at,
        api_key_last4, has_webhook_secret,
        webhook_header, webhook_sig_encoding, webhook_sig_algo,
        allowed_ips, enabled_methods, success_url, cancel_url,
        gateway_fee_bearer, settlement_release_policy,
        auto_cancel_on_manual_pay, auto_cancel_on_edit,
        key_version, revision, sandbox_allowed,
        last_tested_at, last_test_ok, last_test_error,
        sandbox_validated_at, duplicate_test_passed_at, invalid_sig_test_passed_at,
        last_simulated_at, last_webhook_at, last_webhook_status,
        production_checklist_override_by, production_checklist_override_at,
        production_checklist_override_reason,
        lgpd_dpa_accepted_at, intl_transfer_ack_at, tos_version,
        created_at, updated_at, deleted_at
    ) ON financial.tenant_payment_gateways TO authenticated;

    GRANT SELECT ON financial.payment_gateway_credential_rotations TO authenticated;
    GRANT SELECT ON financial.payment_webhook_events TO authenticated;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        GRANT SELECT (
            id, tenant_id, provider, environment, status, is_default,
            webhook_key_last6, previous_webhook_key_expires_at,
            api_key_last4, has_webhook_secret,
            webhook_header, webhook_sig_encoding, webhook_sig_algo,
            allowed_ips, enabled_methods, success_url, cancel_url,
            gateway_fee_bearer, settlement_release_policy,
            auto_cancel_on_manual_pay, auto_cancel_on_edit,
            key_version, revision, sandbox_allowed,
            last_tested_at, last_test_ok, last_test_error,
            sandbox_validated_at, duplicate_test_passed_at, invalid_sig_test_passed_at,
            last_simulated_at, last_webhook_at, last_webhook_status,
            production_checklist_override_by, production_checklist_override_at,
            production_checklist_override_reason,
            lgpd_dpa_accepted_at, intl_transfer_ack_at, tos_version,
            created_at, updated_at, deleted_at
        ) ON financial.tenant_payment_gateways TO toca_app;
        GRANT SELECT ON financial.payment_gateway_credential_rotations TO toca_app;
        GRANT SELECT ON financial.payment_webhook_events TO toca_app;
    END IF;

    FOREACH r IN ARRAY ARRAY['service_role', 'toca_service', 'suitee_service'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format(
                'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE financial.tenant_payment_gateways, financial.payment_gateway_credential_rotations, financial.payment_webhook_events, financial.payment_gateway_customers, financial.payment_gateway_pending_actions, financial.payment_link_batch_jobs, financial.payment_link_batch_items TO %I',
                r
            );
            EXECUTE format(
                'REVOKE UPDATE, DELETE, TRUNCATE ON TABLE financial.payment_gateway_credential_rotations FROM %I',
                r
            );
        END IF;
    END LOOP;
END $$;
