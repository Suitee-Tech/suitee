-- Onda 3: Saúde, fila de cancelamentos auditável, índices de performance e retenção.
-- Estritamente aditiva e idempotente (lock_timeout = 5s).
SET LOCAL lock_timeout = '5s';

-- 1. Latência do último teste de conexão em tenant_payment_gateways
ALTER TABLE financial.tenant_payment_gateways
    ADD COLUMN IF NOT EXISTS last_test_latency_ms int
        CHECK (last_test_latency_ms IS NULL OR last_test_latency_ms >= 0);

-- 2. Retry manual e resolução manual auditáveis em payment_gateway_pending_actions
ALTER TABLE financial.payment_gateway_pending_actions
    ADD COLUMN IF NOT EXISTS manual_retry_count int NOT NULL DEFAULT 0
        CHECK (manual_retry_count >= 0),
    ADD COLUMN IF NOT EXISTS last_manual_retry_at timestamptz,
    ADD COLUMN IF NOT EXISTS last_manual_retry_by text,
    ADD COLUMN IF NOT EXISTS resolved_by text,
    ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
    ADD COLUMN IF NOT EXISTS resolution_note text;

-- Ampliar CHECK de status (preservando dados existentes)
DO $$
DECLARE
    cname text;
BEGIN
    SELECT con.conname INTO cname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'financial'
       AND rel.relname = 'payment_gateway_pending_actions'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) LIKE '%failed_permanent%';
    IF cname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE financial.payment_gateway_pending_actions DROP CONSTRAINT %I', cname);
    END IF;
    ALTER TABLE financial.payment_gateway_pending_actions
        ADD CONSTRAINT chk_pg_pending_actions_status
            CHECK (status IN ('pending', 'processing', 'completed', 'failed_permanent', 'not_supported', 'resolved_manual'))
            NOT VALID;
END $$;

ALTER TABLE financial.payment_gateway_pending_actions
    VALIDATE CONSTRAINT chk_pg_pending_actions_status;

-- 3. Ampliar máquina de estados payment_link_state em financial.charges
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_charges_payment_link_state') THEN
        ALTER TABLE financial.charges DROP CONSTRAINT chk_charges_payment_link_state;
    END IF;
    ALTER TABLE financial.charges
        ADD CONSTRAINT chk_charges_payment_link_state
            CHECK (payment_link_state IN (
                'none', 'generating', 'active', 'expired', 'stale',
                'cancelling', 'cancelled', 'cancel_unsupported', 'cancel_failed'
            )) NOT VALID;
END $$;

ALTER TABLE financial.charges VALIDATE CONSTRAINT chk_charges_payment_link_state;

-- 4. Índices compostos/parciais reais para os caminhos quentes de saúde, timeline e purge
CREATE INDEX IF NOT EXISTS idx_financial_charges_gw_open_status
    ON financial.charges (tenant_id, gateway_config_id)
    WHERE deleted_at IS NULL
      AND gateway_config_id IS NOT NULL
      AND (metadata->>'status') IN ('PENDING', 'OVERDUE', 'PARTIALLY_PAID');

CREATE INDEX IF NOT EXISTS idx_pwe_tenant_received_gw_status
    ON financial.payment_webhook_events (tenant_id, received_at DESC, gateway_config_id, status)
    WHERE gateway_config_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pwe_tenant_charge_received_id
    ON financial.payment_webhook_events (tenant_id, charge_id, received_at DESC, id DESC)
    WHERE charge_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pwe_reprocessed_from
    ON financial.payment_webhook_events (tenant_id, reprocessed_from_id)
    WHERE reprocessed_from_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pg_pending_actions_tenant_gw_status
    ON financial.payment_gateway_pending_actions (tenant_id, gateway_config_id, status, updated_at DESC);

-- 5. Função de retenção em lotes para payment_webhook_events (segura contra FK reprocessed_from_id)
CREATE OR REPLACE FUNCTION financial.purge_old_payment_webhook_events(batch_limit int DEFAULT 5000)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = financial, pg_temp
AS $$
DECLARE
    deleted_count int := 0;
BEGIN
    WITH victims AS (
        SELECT e.id
          FROM financial.payment_webhook_events e
         WHERE (
             (e.is_simulated = true AND e.received_at < now() - interval '7 days')
             OR (e.status IN ('ignored', 'signature_invalid', 'ip_blocked') AND e.received_at < now() - interval '30 days')
             OR (e.status = 'duplicate' AND e.received_at < now() - interval '45 days')
             OR (e.status IN ('processed', 'error', 'amount_mismatch', 'tenant_mismatch', 'environment_mismatch') AND e.received_at < now() - interval '365 days')
         )
           AND NOT EXISTS (
               SELECT 1 FROM financial.payment_webhook_events r
                WHERE r.tenant_id = e.tenant_id
                  AND r.reprocessed_from_id = e.id
           )
         ORDER BY e.received_at ASC
         LIMIT GREATEST(1, LEAST(batch_limit, 10000))
    )
    DELETE FROM financial.payment_webhook_events t
     USING victims v
     WHERE t.id = v.id;
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END $$;

REVOKE ALL ON FUNCTION financial.purge_old_payment_webhook_events(int) FROM PUBLIC, anon, authenticated;
