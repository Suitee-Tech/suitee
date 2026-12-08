-- Enforce unique non-null delivery_id on signature.webhook_events so webhook
-- retries/replays cannot trigger duplicate envelope transitions or event emissions.

DELETE FROM signature.webhook_events a
USING (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY delivery_id
               ORDER BY processed DESC, received_at ASC, id ASC
           ) AS rn
    FROM signature.webhook_events
    WHERE delivery_id IS NOT NULL
) b
WHERE a.id = b.id
  AND b.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_signature_webhook_events_delivery_id
    ON signature.webhook_events (delivery_id)
    WHERE delivery_id IS NOT NULL;
