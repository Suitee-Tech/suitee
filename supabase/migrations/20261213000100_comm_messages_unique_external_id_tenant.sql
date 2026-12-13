-- Recreate uq_comm_messages_channel_external_id scoped by tenant_id so a
-- message external_id on one tenant never collides or is dropped via
-- ON CONFLICT DO NOTHING on another tenant.

DROP INDEX IF EXISTS comm.uq_comm_messages_channel_external_id;

CREATE UNIQUE INDEX IF NOT EXISTS uq_comm_messages_channel_external_id
    ON comm.messages (tenant_id, (metadata->>'channel_id'), (metadata->>'external_id'))
    WHERE deleted_at IS NULL
      AND NULLIF(metadata->>'external_id', '') IS NOT NULL;
