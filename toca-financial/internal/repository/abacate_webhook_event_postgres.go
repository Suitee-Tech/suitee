package repository

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain"
)

type abacateWebhookEventPostgresRepository struct {
	db *database.PostgresDB
}

func NewAbacateWebhookEventPostgresRepository(db *database.PostgresDB) *abacateWebhookEventPostgresRepository {
	return &abacateWebhookEventPostgresRepository{db: db}
}

// Insert stores a webhook delivery. Returns false (without error) when the
// event id already exists — the caller treats that as an idempotent replay.
func (r *abacateWebhookEventPostgresRepository) Insert(ctx context.Context, e *domain.AbacateWebhookEvent) (bool, error) {
	const q = `
		INSERT INTO financial.abacate_webhook_events
			(event_id, event_type, api_version, dev_mode, tenant_id, raw_body, signature, source_ip)
		VALUES ($1, $2, $3, $4, NULLIF($5, ''), $6, NULLIF($7, ''), NULLIF($8, ''))
		ON CONFLICT (event_id) DO NOTHING`
	res, err := r.db.ExecContext(ctx, q,
		e.EventID, e.EventType, e.APIVersion, e.DevMode, e.TenantID,
		string(e.RawBody), e.Signature, e.SourceIP)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// MarkProcessed records the outcome of dispatching a webhook. An empty procErr
// marks success; a non-empty one records the failure for later replay.
func (r *abacateWebhookEventPostgresRepository) MarkProcessed(ctx context.Context, eventID, procErr string) error {
	const q = `
		UPDATE financial.abacate_webhook_events
		SET processed = ($1 = ''), process_error = NULLIF($1, ''), processed_at = now()
		WHERE event_id = $2`
	_, err := r.db.ExecContext(ctx, q, procErr, eventID)
	return err
}
