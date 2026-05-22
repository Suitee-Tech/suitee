-- Scheduled distributions ("Distribuição Programada") — co-brokerage commission
-- splits and franchise royalties. Each distribution is a set of payable
-- obligations settled manually (Abacate Pay v2 cannot pay third parties).
-- JSONB metadata mirrors financial.charges / financial.withdrawals.

CREATE TABLE IF NOT EXISTS financial.distributions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   text NOT NULL,
    metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);

CREATE INDEX IF NOT EXISTS idx_finance_distributions_tenant
    ON financial.distributions (tenant_id)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_finance_distributions_tenant_kind
    ON financial.distributions (tenant_id, ((metadata->>'kind')))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_finance_distributions_tenant_status
    ON financial.distributions (tenant_id, ((metadata->>'status')))
    WHERE deleted_at IS NULL;
