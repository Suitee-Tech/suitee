-- Refinements for platform subscription indexing and historical payment receipts.

DROP INDEX IF EXISTS financial.idx_finance_platform_subscriptions_abacate_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_subscription_checkout_id
    ON financial.platform_subscriptions ((metadata->'checkout'->>'id'))
    WHERE deleted_at IS NULL AND metadata->'checkout'->>'id' IS NOT NULL;

ALTER TABLE financial.platform_subscription_payments
    ADD COLUMN IF NOT EXISTS plan_tier text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS plan_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS plan_cycle text NOT NULL DEFAULT '';
