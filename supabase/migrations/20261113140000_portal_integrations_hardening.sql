-- Portal integration hardening: provider-aware metadata and lead idempotency.
-- The domain remains JSONB-compatible, but these indexes make the stable
-- external lead identity enforceable across retries and tenants.

CREATE INDEX IF NOT EXISTS idx_portal_integrations_provider
  ON portal.integrations (tenant_id, ((metadata ->> 'portal')))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_portal_integrations_status
  ON portal.integrations (tenant_id, ((metadata ->> 'status')))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_portal_integrations_feed_token_hash
  ON portal.integrations (((metadata ->> 'feed_token_hash')))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_portal_leads_origin_id
  ON portal.leads (
    tenant_id,
    ((metadata ->> 'integration_id')),
    ((metadata ->> 'origin_lead_id'))
  )
  WHERE deleted_at IS NULL
    AND COALESCE(metadata ->> 'origin_lead_id', '') <> '';

CREATE INDEX IF NOT EXISTS idx_portal_leads_origin_listing
  ON portal.leads (
    tenant_id,
    ((metadata ->> 'integration_id')),
    ((metadata ->> 'origin_listing_id'))
  )
  WHERE deleted_at IS NULL;

-- New cache writes carry tenant_id both in the row and in metadata. Existing
-- rows remain readable and can be backfilled from portal.integrations by the
-- deployment migration/runbook without breaking public feed availability.
CREATE INDEX IF NOT EXISTS idx_portal_feed_cache_integration_tenant
  ON portal.feed_cache (tenant_id, id)
  WHERE deleted_at IS NULL;
