-- Create deal.deal_guarantees (Art. 37 Lei 8.245/1991 single active guarantee
-- per deal/contract, audited history when switching) and
-- deal.guarantee_webhook_deliveries (idempotency table prepared for external
-- guarantor/insurer/bureau API webhooks).
--
-- RLS follows supabase/migrations/GUIDELINES.md: single FOR ALL TO authenticated
-- policy wrapping auth.jwt() in (SELECT auth.jwt()) for initplan evaluation,
-- comparing app_metadata.tenant_id and guarded with to_regprocedure('auth.jwt()').

CREATE TABLE IF NOT EXISTS deal.deal_guarantees (
    id                         UUID PRIMARY KEY,
    tenant_id                  UUID NOT NULL,
    deal_id                    UUID NOT NULL REFERENCES deal.deals(id),
    contract_id                UUID NULL REFERENCES deal.contracts(id),
    is_active                  BOOLEAN NOT NULL DEFAULT TRUE,

    -- Operational modality + derived legal Art. 37 category
    type                       TEXT NOT NULL CHECK (type IN (
        'CAUCAO', 'FIADOR', 'SEGURO_FIANCA', 'TITULO_CAPITALIZACAO',
        'GARANTIA_DIGITAL', 'CARTA_FIANCA_BANCARIA', 'CESSAO_FIDUCIARIA', 'SEM_GARANTIA'
    )),
    legal_category             TEXT NOT NULL CHECK (legal_category IN (
        'CAUCAO', 'FIANCA', 'SEGURO_FIANCA', 'CESSAO_FIDUCIARIA_FUNDO', 'SEM_GARANTIA'
    )),
    subtype                    TEXT NULL CHECK (
        subtype IS NULL OR subtype IN ('DINHEIRO', 'IMOVEL', 'MOVEL', 'TITULOS_CDB')
    ),

    -- Workflow state machine
    workflow_status            TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK (workflow_status IN (
        'RASCUNHO', 'DOCUMENTACAO_PENDENTE', 'EM_VALIDACAO_OCR', 'EXIGENCIA_DOCUMENTAL',
        'EM_ANALISE_RISCO', 'APROVADA', 'APROVADA_COM_RESSALVA', 'RECUSADA',
        'MINUTA_GERADA', 'ASSINADA', 'PENDING_POST_SIGN', 'GARANTIA_ATIVA', 'GARANTIA_DESCOBERTA'
    )),
    payout_mode                TEXT NOT NULL DEFAULT 'OWN_PORTFOLIO' CHECK (payout_mode IN (
        'GUARANTEED_PAYOUT', 'OWN_PORTFOLIO'
    )),

    -- Pluggable provider & credit bureau references (Phase 1 default: 'manual')
    provider_code              TEXT NOT NULL DEFAULT 'manual',
    provider_ref               TEXT NULL,
    bureau_code                TEXT NOT NULL DEFAULT 'manual',
    bureau_ref                 TEXT NULL,

    -- Commercial terms, pricing layers & validity
    policy_or_ref              TEXT NULL,
    total_amount_cents         BIGINT NULL,
    installments               INT NULL CHECK (installments IS NULL OR installments >= 0),
    installment_cents          BIGINT NULL,
    charge_monthly             BOOLEAN NOT NULL DEFAULT FALSE,
    billing_channel            TEXT NOT NULL DEFAULT 'NONE' CHECK (billing_channel IN (
        'NONE', 'BOLETO', 'EXTERNAL_CARD', 'INSURER_DIRECT', 'BANK_DIRECT'
    )),
    valid_from                 DATE NULL,
    valid_until                DATE NULL,
    base_rent_cents            BIGINT NULL,
    condominium_cents          BIGINT NULL,
    iptu_monthly_cents         BIGINT NULL,
    fire_insurance_cents       BIGINT NULL,
    package_cents              BIGINT NULL,
    tenant_total_monthly_cents BIGINT NULL,
    move_in_cents              BIGINT NULL,
    verified_income_cents      BIGINT NULL,
    income_multiple            NUMERIC(4,2) NULL,
    commission_kind            TEXT NOT NULL DEFAULT 'NONE' CHECK (commission_kind IN (
        'NONE', 'UPFRONT', 'RECURRING'
    )),
    commission_cents           BIGINT NULL,

    -- Decision, audit & privacy-isolated fields (never exposed in client portal)
    rejection_internal         TEXT NULL,
    restriction_note           TEXT NULL,
    coverages                  JSONB NOT NULL DEFAULT '[]'::jsonb,
    details                    JSONB NOT NULL DEFAULT '{}'::jsonb,
    provider_state             JSONB NOT NULL DEFAULT '{}'::jsonb,
    inactivated_at             TIMESTAMPTZ NULL,
    inactivated_reason         TEXT NULL,
    activated_at               TIMESTAMPTZ NULL,
    version                    INT NOT NULL DEFAULT 1,

    created_by                 UUID NULL,
    created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_deal_guarantees_subtype_only_caucao
        CHECK (subtype IS NULL OR type = 'CAUCAO')
);

-- Art. 37 hard uniqueness: at most ONE active guarantee per deal and contract.
CREATE UNIQUE INDEX IF NOT EXISTS uq_deal_guarantees_active_deal
    ON deal.deal_guarantees (tenant_id, deal_id)
    WHERE is_active = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_deal_guarantees_active_contract
    ON deal.deal_guarantees (tenant_id, contract_id)
    WHERE is_active = TRUE AND contract_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deal_guarantees_expiring
    ON deal.deal_guarantees (tenant_id, valid_until)
    WHERE is_active = TRUE AND workflow_status = 'GARANTIA_ATIVA' AND valid_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deal_guarantees_history
    ON deal.deal_guarantees (tenant_id, deal_id, created_at DESC);

ALTER TABLE deal.deal_guarantees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_all ON deal.deal_guarantees;
DO $$
BEGIN
    IF to_regprocedure('auth.jwt()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE $pol$
            CREATE POLICY tenant_isolation_all ON deal.deal_guarantees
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
                )
        $pol$;
    END IF;
END $$;

-- Webhook delivery deduplication table prepared for external guarantee/bureau APIs.
CREATE TABLE IF NOT EXISTS deal.guarantee_webhook_deliveries (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NULL,
    provider_code TEXT NOT NULL,
    delivery_id   TEXT NOT NULL,
    payload_hash  TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED')),
    received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at  TIMESTAMPTZ NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_guarantee_webhook_deliveries_provider_delivery
    ON deal.guarantee_webhook_deliveries (provider_code, delivery_id);

CREATE INDEX IF NOT EXISTS idx_guarantee_webhook_deliveries_tenant
    ON deal.guarantee_webhook_deliveries (tenant_id, received_at DESC)
    WHERE tenant_id IS NOT NULL;

ALTER TABLE deal.guarantee_webhook_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_all ON deal.guarantee_webhook_deliveries;
DO $$
BEGIN
    IF to_regprocedure('auth.jwt()') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE $pol$
            CREATE POLICY tenant_isolation_all ON deal.guarantee_webhook_deliveries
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
                )
        $pol$;
    END IF;
END $$;

-- Runtime grants (idempotent; safe across Supabase and AWS RDS role sets).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT USAGE ON SCHEMA deal TO authenticated;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE deal.deal_guarantees, deal.guarantee_webhook_deliveries
            TO authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        GRANT USAGE ON SCHEMA deal TO toca_app;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE deal.deal_guarantees, deal.guarantee_webhook_deliveries
            TO toca_app;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_service') THEN
        GRANT USAGE ON SCHEMA deal TO toca_service;
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE deal.deal_guarantees, deal.guarantee_webhook_deliveries
            TO toca_service;
    END IF;
END $$;
