-- Migration: uq_comm_messages_channel_external_id
-- Deduplica mensagens inbound do WhatsApp (OpenWA data.id por canal) para
-- tornar retries de webhook idempotentes no nível do Postgres.

WITH ranked AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY tenant_id, (metadata->>'channel_id'), (metadata->>'external_id')
           ORDER BY created_at ASC, id ASC
         ) AS rn
  FROM comm.messages
  WHERE deleted_at IS NULL
    AND NULLIF(metadata->>'external_id', '') IS NOT NULL
)
UPDATE comm.messages m
SET deleted_at = NOW()
FROM ranked r
WHERE m.id = r.id
  AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_messages_channel_external_id
  ON comm.messages ((metadata->>'channel_id'), (metadata->>'external_id'))
  WHERE deleted_at IS NULL
    AND NULLIF(metadata->>'external_id', '') IS NOT NULL;
