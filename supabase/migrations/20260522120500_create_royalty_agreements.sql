-- Franchise royalty agreements — recurring obligations of the agency to a
-- franchisor. The distribution scheduler reads due agreements (active and
-- next_run_at <= now) and emits a financial.distributions row each period.

CREATE TABLE IF NOT EXISTS financial.royalty_agreements (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   text NOT NULL,
    metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);

CREATE INDEX IF NOT EXISTS idx_finance_royalty_agreements_tenant
    ON financial.royalty_agreements (tenant_id)
    WHERE deleted_at IS NULL;
