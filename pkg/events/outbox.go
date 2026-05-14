package events

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	pkgctx "github.com/oginoino/toca/pkg/context"
)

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

	query := `
		SELECT id, tenant_id, event_name, payload, attempts
		FROM events.outbox_events
		WHERE status = 'PENDING'
		ORDER BY created_at ASC
		LIMIT 50
	`

	rows, err := b.pgDB.QueryServiceRows(ctx, query)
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
		if err != nil {
			_ = b.pgDB.ExecService(ctx, `
				UPDATE events.outbox_events 
				SET attempts = attempts + 1, last_error = $1 
				WHERE id = $2
			`, err.Error(), doc.ID)
			continue
		}

		_ = b.pgDB.ExecService(ctx, `
			UPDATE events.outbox_events 
			SET status = 'PUBLISHED', published_at = NOW(), last_error = NULL 
			WHERE id = $1
		`, doc.ID)
	}
}
