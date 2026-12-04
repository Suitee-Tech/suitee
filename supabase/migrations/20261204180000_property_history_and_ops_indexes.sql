-- Property Details deep integration:
-- 1. Persist price change history (sale & rent with delta R$ and %) in core.property_price_history
-- 2. Persist ownership history (start, end, share %, reason, deal/contract link) in core.property_owner_history
-- 3. Add tenant-scoped property_id JSONB indexes for maintenance, inspections, contracts, and commissions

-- ── 1. core.property_price_history ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS core.property_price_history (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL,
    property_id     UUID NOT NULL,
    price_kind      TEXT NOT NULL CHECK (price_kind IN ('sale', 'rent')),
    previous_amount NUMERIC(15, 2),
    new_amount      NUMERIC(15, 2) NOT NULL,
    delta_amount    NUMERIC(15, 2) NOT NULL DEFAULT 0,
    delta_pct       NUMERIC(8, 2),
    currency        TEXT NOT NULL DEFAULT 'BRL',
    source          TEXT NOT NULL DEFAULT 'manual',
    changed_by      UUID,
    changed_by_name TEXT,
    notes           TEXT,
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_core_property_price_history_prop
    ON core.property_price_history (tenant_id, property_id, recorded_at DESC);

DROP POLICY IF EXISTS tenant_isolation_select ON core.property_price_history;
CREATE POLICY tenant_isolation_select ON core.property_price_history
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_price_history;
CREATE POLICY tenant_isolation_modify ON core.property_price_history
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    )
    WITH CHECK (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

ALTER TABLE core.property_price_history ENABLE ROW LEVEL SECURITY;

-- Backfill baseline & original->current price delta for existing properties (idempotent)
INSERT INTO core.property_price_history (
    tenant_id, property_id, price_kind, previous_amount, new_amount,
    delta_amount, delta_pct, currency, source, recorded_at
)
SELECT
    p.tenant_id,
    p.id,
    'sale',
    NULL,
    CASE
        WHEN COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'original_amount', '')::numeric, 0) > 0
         AND COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'original_amount', '')::numeric, 0)
             <> COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'current_amount', '')::numeric, 0)
        THEN (p.metadata->'pricing'->'sale_price'->>'original_amount')::numeric(15, 2)
        ELSE (p.metadata->'pricing'->'sale_price'->>'current_amount')::numeric(15, 2)
    END,
    0,
    NULL,
    COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'currency', ''), 'BRL'),
    'initial',
    COALESCE(p.created_at, NOW())
FROM core.properties p
WHERE p.deleted_at IS NULL
  AND COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'current_amount', '')::numeric, 0) > 0
  AND NOT EXISTS (
      SELECT 1 FROM core.property_price_history h
      WHERE h.tenant_id = p.tenant_id AND h.property_id = p.id AND h.price_kind = 'sale'
  );

INSERT INTO core.property_price_history (
    tenant_id, property_id, price_kind, previous_amount, new_amount,
    delta_amount, delta_pct, currency, source, recorded_at
)
SELECT
    p.tenant_id,
    p.id,
    'sale',
    orig.val,
    curr.val,
    (curr.val - orig.val)::numeric(15, 2),
    ROUND((((curr.val - orig.val) / orig.val) * 100.0)::numeric, 2),
    COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'currency', ''), 'BRL'),
    'backfill',
    COALESCE(p.updated_at, p.created_at, NOW())
FROM core.properties p
CROSS JOIN LATERAL (
    SELECT
        COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'original_amount', '')::numeric, 0)::numeric(15, 2) AS val
) orig
CROSS JOIN LATERAL (
    SELECT
        COALESCE(NULLIF(p.metadata->'pricing'->'sale_price'->>'current_amount', '')::numeric, 0)::numeric(15, 2) AS val
) curr
WHERE p.deleted_at IS NULL
  AND orig.val > 0
  AND curr.val > 0
  AND orig.val <> curr.val
  AND NOT EXISTS (
      SELECT 1 FROM core.property_price_history h
      WHERE h.tenant_id = p.tenant_id AND h.property_id = p.id AND h.price_kind = 'sale' AND h.source = 'backfill'
  );

INSERT INTO core.property_price_history (
    tenant_id, property_id, price_kind, previous_amount, new_amount,
    delta_amount, delta_pct, currency, source, recorded_at
)
SELECT
    p.tenant_id,
    p.id,
    'rent',
    NULL,
    CASE
        WHEN COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'original_amount', '')::numeric, 0) > 0
         AND COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'original_amount', '')::numeric, 0)
             <> COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'current_amount', '')::numeric, 0)
        THEN (p.metadata->'pricing'->'rent_price'->>'original_amount')::numeric(15, 2)
        ELSE (p.metadata->'pricing'->'rent_price'->>'current_amount')::numeric(15, 2)
    END,
    0,
    NULL,
    COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'currency', ''), 'BRL'),
    'initial',
    COALESCE(p.created_at, NOW())
FROM core.properties p
WHERE p.deleted_at IS NULL
  AND COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'current_amount', '')::numeric, 0) > 0
  AND NOT EXISTS (
      SELECT 1 FROM core.property_price_history h
      WHERE h.tenant_id = p.tenant_id AND h.property_id = p.id AND h.price_kind = 'rent'
  );

INSERT INTO core.property_price_history (
    tenant_id, property_id, price_kind, previous_amount, new_amount,
    delta_amount, delta_pct, currency, source, recorded_at
)
SELECT
    p.tenant_id,
    p.id,
    'rent',
    orig.val,
    curr.val,
    (curr.val - orig.val)::numeric(15, 2),
    ROUND((((curr.val - orig.val) / orig.val) * 100.0)::numeric, 2),
    COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'currency', ''), 'BRL'),
    'backfill',
    COALESCE(p.updated_at, p.created_at, NOW())
FROM core.properties p
CROSS JOIN LATERAL (
    SELECT
        COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'original_amount', '')::numeric, 0)::numeric(15, 2) AS val
) orig
CROSS JOIN LATERAL (
    SELECT
        COALESCE(NULLIF(p.metadata->'pricing'->'rent_price'->>'current_amount', '')::numeric, 0)::numeric(15, 2) AS val
) curr
WHERE p.deleted_at IS NULL
  AND orig.val > 0
  AND curr.val > 0
  AND orig.val <> curr.val
  AND NOT EXISTS (
      SELECT 1 FROM core.property_price_history h
      WHERE h.tenant_id = p.tenant_id AND h.property_id = p.id AND h.price_kind = 'rent' AND h.source = 'backfill'
  );

-- ── 2. core.property_owner_history ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS core.property_owner_history (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   UUID NOT NULL,
    property_id UUID NOT NULL,
    lead_id     UUID NOT NULL,
    owner_name  TEXT,
    owner_type  TEXT NOT NULL DEFAULT 'person',
    percentage  NUMERIC(5, 2),
    started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at    TIMESTAMPTZ,
    is_current  BOOLEAN NOT NULL DEFAULT true,
    reason      TEXT NOT NULL DEFAULT 'manual',
    deal_id     UUID,
    contract_id UUID,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_core_property_owner_history_prop
    ON core.property_owner_history (tenant_id, property_id, is_current DESC, started_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_property_owner_history_current
    ON core.property_owner_history (tenant_id, property_id, lead_id)
    WHERE is_current = true;

DROP POLICY IF EXISTS tenant_isolation_select ON core.property_owner_history;
CREATE POLICY tenant_isolation_select ON core.property_owner_history
    FOR SELECT TO authenticated
    USING (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

DROP POLICY IF EXISTS tenant_isolation_modify ON core.property_owner_history;
CREATE POLICY tenant_isolation_modify ON core.property_owner_history
    FOR ALL TO authenticated
    USING (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    )
    WITH CHECK (
        tenant_id = NULLIF(
            auth.jwt() -> 'app_metadata' ->> 'tenant_id',
            ''
        )::uuid
    );

ALTER TABLE core.property_owner_history ENABLE ROW LEVEL SECURITY;

-- Backfill current owners from metadata.owners[] (with legacy metadata.owner fallback)
INSERT INTO core.property_owner_history (
    tenant_id, property_id, lead_id, owner_type, percentage,
    started_at, is_current, reason
)
SELECT
    p.tenant_id,
    p.id,
    (elem->>'id')::uuid,
    COALESCE(NULLIF(elem->>'type', ''), 'person'),
    NULLIF(elem->>'percentage', '')::numeric(5, 2),
    COALESCE(
        CASE
            WHEN elem->>'since' ~ '^(19|20)[0-9]{2}-'
            THEN (elem->>'since')::timestamptz
            ELSE NULL
        END,
        p.created_at,
        NOW()
    ),
    true,
    'initial'
FROM core.properties p
CROSS JOIN LATERAL (
    SELECT jsonb_array_elements(
        CASE
            WHEN jsonb_typeof(p.metadata->'owners') = 'array' AND jsonb_array_length(p.metadata->'owners') > 0
            THEN p.metadata->'owners'
            WHEN NULLIF(p.metadata->'owner'->>'id', '') IS NOT NULL
            THEN jsonb_build_array(p.metadata->'owner')
            ELSE '[]'::jsonb
        END
    ) AS elem
) owners_expanded
WHERE p.deleted_at IS NULL
  AND NULLIF(elem->>'id', '') IS NOT NULL
  AND (elem->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  AND NOT EXISTS (
      SELECT 1 FROM core.property_owner_history h
      WHERE h.tenant_id = p.tenant_id
        AND h.property_id = p.id
        AND h.lead_id = (elem->>'id')::uuid
        AND h.is_current = true
  );

-- Runtime table grants for toca_app / toca_service (idempotent)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE core.property_price_history, core.property_owner_history
            TO toca_app;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'toca_service') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON TABLE core.property_price_history, core.property_owner_history
            TO toca_service;
    END IF;
END $$;

-- ── 3. property_id lookup indexes for integrated modules ─────────────────────
CREATE INDEX IF NOT EXISTS idx_ops_maintenance_property_id
    ON ops.maintenance (tenant_id, ((metadata->>'property_id')))
    WHERE deleted_at IS NULL AND (metadata->>'property_id') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ops_inspections_property_id
    ON ops.inspections (tenant_id, ((metadata->>'property_id')))
    WHERE deleted_at IS NULL AND (metadata->>'property_id') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deal_contracts_property_id
    ON deal.contracts (tenant_id, ((metadata->>'property_id')))
    WHERE deleted_at IS NULL AND (metadata->>'property_id') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_financial_commissions_property_id
    ON financial.commissions (tenant_id, ((metadata->>'property_id')))
    WHERE deleted_at IS NULL AND (metadata->>'property_id') IS NOT NULL;
