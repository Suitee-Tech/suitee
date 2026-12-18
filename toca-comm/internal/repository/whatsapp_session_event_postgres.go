package repository

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// WhatsAppSessionEventRepository define operações de persistência de eventos
// de auditoria de sessão OpenWA (append-only — sem Update ou Delete).
type WhatsAppSessionEventRepository interface {
	// Insert registra um novo evento de mudança de estado (imutável).
	Insert(ctx context.Context, ev *message.WhatsAppSessionEvent) error

	// ListByTenant retorna os eventos mais recentes do tenant (paginado).
	// limit máximo: 100 (para prevenir query pesada). offset para paginação.
	ListByTenant(ctx context.Context, tenantID string, limit, offset int) ([]*message.WhatsAppSessionEvent, error)
}

// whatsAppSessionEventPostgresRepository implementa WhatsAppSessionEventRepository.
type whatsAppSessionEventPostgresRepository struct {
	db *database.PostgresDB
}

// NewWhatsAppSessionEventPostgresRepository cria o repositório.
func NewWhatsAppSessionEventPostgresRepository(db *database.PostgresDB) WhatsAppSessionEventRepository {
	return &whatsAppSessionEventPostgresRepository{db: db}
}

// Insert persiste um evento de mudança de estado da sessão OpenWA.
// Falha silenciosa é responsabilidade do caller (service usa best-effort).
func (r *whatsAppSessionEventPostgresRepository) Insert(ctx context.Context, ev *message.WhatsAppSessionEvent) error {
	metadataJSON, err := marshalMetadata(ev.Metadata)
	if err != nil {
		return fmt.Errorf("whatsapp_session_event.insert: marshal metadata: %w", err)
	}

	const q = `
		INSERT INTO comm.whatsapp_session_events (
			tenant_id, session_id, event_type, status_raw, phone, occurred_at, metadata
		) VALUES ($1, $2, $3, $4, $5, $6, $7)`

	_, err = r.db.ExecContext(ctx, q,
		ev.TenantID,
		ev.SessionID,
		ev.EventType,
		nullableStr(ev.StatusRaw),
		nullableStr(ev.Phone),
		ev.OccurredAt,
		nullableJSONStr(metadataJSON),
	)
	if err != nil {
		return fmt.Errorf("whatsapp_session_event.insert (tenant=%s type=%s): %w", ev.TenantID, ev.EventType, err)
	}
	return nil
}

// ListByTenant retorna os eventos mais recentes do tenant, em ordem decrescente.
// limit é clamped a [1, 100] para prevenir queries pesadas.
func (r *whatsAppSessionEventPostgresRepository) ListByTenant(ctx context.Context, tenantID string, limit, offset int) ([]*message.WhatsAppSessionEvent, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}

	const q = `
		SELECT
			id, tenant_id, session_id, event_type,
			COALESCE(status_raw, ''),
			COALESCE(phone, ''),
			occurred_at,
			metadata
		FROM comm.whatsapp_session_events
		WHERE tenant_id = $1
		ORDER BY occurred_at DESC
		LIMIT $2 OFFSET $3`

	rows, err := r.db.QueryContext(ctx, q, tenantID, limit, offset)
	if err != nil {
		return nil, fmt.Errorf("whatsapp_session_event.list (tenant=%s): %w", tenantID, err)
	}
	defer rows.Close()

	var events []*message.WhatsAppSessionEvent
	for rows.Next() {
		var ev message.WhatsAppSessionEvent
		var metaRaw []byte
		if err := rows.Scan(
			&ev.ID,
			&ev.TenantID,
			&ev.SessionID,
			&ev.EventType,
			&ev.StatusRaw,
			&ev.Phone,
			&ev.OccurredAt,
			&metaRaw,
		); err != nil {
			return nil, fmt.Errorf("whatsapp_session_event.scan: %w", err)
		}
		if len(metaRaw) > 0 {
			_ = json.Unmarshal(metaRaw, &ev.Metadata)
		}
		events = append(events, &ev)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("whatsapp_session_event.rows: %w", err)
	}
	return events, nil
}

// ─── helpers privados ────────────────────────────────────────────────────────

func marshalMetadata(m map[string]any) ([]byte, error) {
	if len(m) == 0 {
		return nil, nil
	}
	return json.Marshal(m)
}

func nullableStr(s string) interface{} {
	if s == "" {
		return nil
	}
	return s
}

func nullableJSONStr(b []byte) interface{} {
	if len(b) == 0 {
		return nil
	}
	return string(b)
}


