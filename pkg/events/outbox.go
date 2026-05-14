package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/metrics"
)

// MaxOutboxAttempts caps the number of publish retries before the drainer
// moves an outbox row to status='FAILED'. With exponential backoff (see
// outboxBackoff) attempts 0..9 cover ~1s+2s+...+30min before giving up,
// well past any transient broker outage. Once FAILED, the row must be
// inspected and replayed manually (clear next_attempt_at + reset to
// PENDING) — a known-bad payload should not be retried forever.
const MaxOutboxAttempts = 10

// outboxBackoff returns the delay before the next attempt for a given
// attempt count. Capped at 30 minutes so very high attempt counts still
// retry within a reasonable window after the cap is lifted.
func outboxBackoff(attempts int) time.Duration {
	if attempts < 0 {
		attempts = 0
	}
	if attempts > 20 {
		attempts = 20
	}
	delay := time.Duration(1<<attempts) * time.Second
	if delay > 30*time.Minute {
		delay = 30 * time.Minute
	}
	return delay
}

type outboxEventDoc struct {
	ID          string     `json:"id"`
	Event       string     `json:"event"`
	TenantID    string     `json:"tenant_id,omitempty"`
	Payload     []byte     `json:"payload"`
	CreatedAt   time.Time  `json:"created_at"`
	PublishedAt *time.Time `json:"published_at,omitempty"`
	Attempts    int        `json:"attempts"`
	LastError   string     `json:"last_error,omitempty"`
}

// PublishReliable persists the event to events.outbox_events and lets the
// background drainer (startOutboxPublisher) publish it asynchronously. If the
// outbox is not configured (pgDB == nil), falls back to direct Publish so
// callers in lightweight setups still get delivery.
func (b *RabbitMQEventBus) PublishReliable(ctx context.Context, event Event) error {
	if b == nil {
		return fmt.Errorf("event bus is nil")
	}
	if b.pgDB == nil {
		return b.Publish(ctx, event)
	}
	_, err := b.EnqueueOutbox(ctx, event)
	return err
}

func (b *RabbitMQEventBus) EnqueueOutbox(ctx context.Context, event Event) (string, error) {
	if b == nil || b.pgDB == nil {
		return "", fmt.Errorf("outbox not configured or pgDB is nil")
	}
	if event == nil {
		return "", fmt.Errorf("event is nil")
	}

	payloadBytes, err := json.Marshal(event.Payload())
	if err != nil {
		return "", fmt.Errorf("failed to marshal event payload: %w", err)
	}

	var tenantID string
	if tid, err := pkgctx.GetTenantID(ctx); err == nil && tid != "" {
		tenantID = tid
	} else {
		if payloadMap, ok := event.Payload().(map[string]interface{}); ok {
			if tid, ok := payloadMap["tenant_id"].(string); ok {
				tenantID = tid
			}
		}
	}

	query := `
		INSERT INTO events.outbox_events (tenant_id, event_name, payload, status)
		VALUES ($1, $2, $3, 'PENDING')
		RETURNING id
	`

	var msgID string
	var tid interface{} = nil
	if tenantID != "" {
		tid = tenantID
	}

	err = b.pgDB.QueryRowContext(ctx, query, tid, event.Name(), string(payloadBytes)).Scan(&msgID)
	if err != nil {
		return "", fmt.Errorf("failed to insert outbox event: %w", err)
	}

	return msgID, nil
}

func (b *RabbitMQEventBus) startOutboxPublisher() {
	if b == nil || b.pgDB == nil {
		return
	}

	go func() {
		ticker := time.NewTicker(2 * time.Second)
		defer ticker.Stop()

		for {
			select {
			case <-b.closeCh:
				return
			case <-ticker.C:
				b.drainOutboxOncePG()
			}
		}
	}()
}

func (b *RabbitMQEventBus) drainOutboxOncePG() {
	b.mu.Lock()
	ch := b.channel
	b.mu.Unlock()
	if ch == nil {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Pulls only rows whose backoff window has elapsed and whose attempt
	// budget hasn't been exhausted. Legacy rows (next_attempt_at NULL) match
	// the NULL branch and behave like before.
	query := `
		SELECT id, tenant_id, event_name, payload, attempts
		FROM events.outbox_events
		WHERE status = 'PENDING'
		  AND attempts < $1
		  AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
		ORDER BY created_at ASC
		LIMIT 50
	`

	rows, err := b.pgDB.QueryServiceRows(ctx, query, MaxOutboxAttempts)
	if err != nil {
		log.Printf("Outbox: find failed: %v", err)
		return
	}
	defer rows.Close()

	var pending []outboxEventDoc
	for rows.Next() {
		var doc outboxEventDoc
		var tid *string
		if err := rows.Scan(&doc.ID, &tid, &doc.Event, &doc.Payload, &doc.Attempts); err != nil {
			log.Printf("Outbox: scan failed: %v", err)
			continue
		}
		if tid != nil {
			doc.TenantID = *tid
		}
		pending = append(pending, doc)
	}

	for _, doc := range pending {
		err := b.publishRaw(ctx, doc.Event, doc.Payload, doc.TenantID, doc.ID)
		if err == nil {
			_ = b.pgDB.ExecService(ctx, `
				UPDATE events.outbox_events
				SET status = 'PUBLISHED', published_at = NOW(), last_error = NULL, next_attempt_at = NULL
				WHERE id = $1
			`, doc.ID)
			continue
		}

		metrics.IncOutboxPublishError(doc.Event)

		nextAttempts := doc.Attempts + 1
		if nextAttempts >= MaxOutboxAttempts {
			// Final attempt — mark FAILED so the drainer stops picking it
			// up. Operators (or a future replay tool) must re-enable it
			// manually after fixing the root cause.
			_ = b.pgDB.ExecService(ctx, `
				UPDATE events.outbox_events
				SET status = 'FAILED', attempts = $1, last_error = $2, next_attempt_at = NULL
				WHERE id = $3
			`, nextAttempts, err.Error(), doc.ID)
			metrics.IncOutboxFailed(doc.Event)
			log.Printf("Outbox: event %s/%s exhausted retries after %d attempts, marked FAILED: %v",
				doc.Event, doc.ID, nextAttempts, err)
			continue
		}

		// Schedule the next attempt with exponential backoff.
		backoffSec := int(outboxBackoff(nextAttempts).Seconds())
		_ = b.pgDB.ExecService(ctx, `
			UPDATE events.outbox_events
			SET attempts = $1,
			    last_error = $2,
			    next_attempt_at = NOW() + ($3 * INTERVAL '1 second')
			WHERE id = $4
		`, nextAttempts, err.Error(), backoffSec, doc.ID)
	}

	b.refreshOutboxAndDLQGauges(ctx)
}

// refreshOutboxAndDLQGauges keeps the Prometheus gauges in sync with the
// current state of events.outbox_events and events.dlq_events. Cheap aggregate
// queries — runs once per drainer cycle (default 2s) which is well under
// scrape interval. Best-effort: failures are logged and the previous gauge
// value is preserved.
func (b *RabbitMQEventBus) refreshOutboxAndDLQGauges(ctx context.Context) {
	if b == nil || b.pgDB == nil {
		return
	}
	var pending, failed, dlqPending int64
	if err := b.pgDB.QueryServiceRow(ctx,
		`SELECT
		    COUNT(*) FILTER (WHERE status = 'PENDING'),
		    COUNT(*) FILTER (WHERE status = 'FAILED')
		FROM events.outbox_events`,
	).Scan(&pending, &failed); err != nil {
		log.Printf("Outbox: failed to refresh outbox gauges: %v", err)
	} else {
		metrics.SetOutboxPending(pending)
		metrics.SetOutboxFailedGauge(failed)
	}

	if err := b.pgDB.QueryServiceRow(ctx,
		`SELECT COUNT(*) FROM events.dlq_events WHERE replayed_at IS NULL`,
	).Scan(&dlqPending); err != nil {
		log.Printf("Outbox: failed to refresh DLQ gauge: %v", err)
	} else {
		metrics.SetDLQPending(dlqPending)
	}
}
