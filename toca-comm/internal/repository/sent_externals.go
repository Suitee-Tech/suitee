package repository

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/database"
)

// SentExternalsRepository tracks which external dispatches (WhatsApp/SMS/Email)
// have already been performed for a given source event + channel + recipient.
// Used to make external dispatch idempotent across RabbitMQ redeliveries.
type SentExternalsRepository interface {
	// RegisterIfFirst attempts to record a dispatch. Returns true when the row
	// was newly inserted (caller should perform the real dispatch) and false
	// when the same (event_id, channel, recipient_id) was already recorded
	// (caller MUST skip the dispatch to avoid duplicate messages).
	RegisterIfFirst(ctx context.Context, eventID, channel, recipientID, tenantID string) (bool, error)
}

type sentExternalsPostgresRepository struct {
	db *database.PostgresDB
}

func NewSentExternalsPostgresRepository(db *database.PostgresDB) SentExternalsRepository {
	return &sentExternalsPostgresRepository{db: db}
}

// RegisterIfFirst uses the service-role pool because subscribers running
// without a JWT context still need to register dispatches. The CHECK on
// channel is enforced at the DB level (see migration).
func (r *sentExternalsPostgresRepository) RegisterIfFirst(ctx context.Context, eventID, channel, recipientID, tenantID string) (bool, error) {
	if eventID == "" || channel == "" || recipientID == "" || tenantID == "" {
		return false, fmt.Errorf("event_id, channel, recipient_id and tenant_id are required")
	}
	if r.db == nil || r.db.ServicePool == nil {
		// In tests without a wired DB the helper is a permissive no-op so the
		// dispatch still happens — production always has a service pool.
		return true, nil
	}
	query := `
		INSERT INTO comm.sent_externals (event_id, channel, recipient_id, tenant_id)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (event_id, channel, recipient_id) DO NOTHING
	`
	res, err := r.db.ServicePool.Exec(ctx, query, eventID, channel, recipientID, tenantID)
	if err != nil {
		return false, fmt.Errorf("register sent_external: %w", err)
	}
	return res.RowsAffected() > 0, nil
}
