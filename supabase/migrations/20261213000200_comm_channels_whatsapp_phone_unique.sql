-- Enforce uniqueness per (tenant_id, external_phone) on active WhatsApp
-- channels so concurrent OpenWA webhooks (including unresolved @lid senders)
-- cannot create duplicate channels for the same contact.

WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY tenant_id, (metadata->>'external_phone')
               ORDER BY created_at ASC, id ASC
           ) AS rn
    FROM comm.channels
    WHERE deleted_at IS NULL
      AND (metadata->>'type') = 'whatsapp'
      AND NULLIF(metadata->>'external_phone', '') IS NOT NULL
)
UPDATE comm.channels c
SET deleted_at = NOW(),
    updated_at = NOW()
FROM ranked r
WHERE c.id = r.id
  AND r.rn > 1
  AND c.deleted_at IS NULL;

DROP INDEX IF EXISTS comm.idx_comm_channels_whatsapp_phone;

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_channels_whatsapp_phone
    ON comm.channels (tenant_id, ((metadata->>'external_phone')))
    WHERE deleted_at IS NULL
      AND (metadata->>'type') = 'whatsapp'
      AND NULLIF(metadata->>'external_phone', '') IS NOT NULL;
