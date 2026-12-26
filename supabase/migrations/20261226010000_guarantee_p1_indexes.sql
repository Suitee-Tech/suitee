-- Índices parciais para eliminar full scans no sweep cross-tenant de expiração
-- de garantias e no relatório de comissões acessórias (3.1.05).

CREATE INDEX IF NOT EXISTS idx_deal_guarantees_expiring_global
    ON deal.deal_guarantees (valid_until, id)
    WHERE is_active = TRUE
      AND workflow_status = 'GARANTIA_ATIVA'
      AND valid_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_finance_rentals_guarantee_comm
    ON financial.rentals (tenant_id, created_at)
    WHERE deleted_at IS NULL
      AND (metadata->'guarantee'->>'commission_cents') IS NOT NULL;
