package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// WhatsAppSessionRepository define operações de persistência para sessões OpenWA.
// Cada tenant tem no máximo uma sessão (UNIQUE tenant_id na tabela).
type WhatsAppSessionRepository interface {
	// GetByTenantID retorna a sessão do tenant ou nil quando não existe.
	// Retorna ErrWhatsAppSessionNotFound quando não há linha para o tenant.
	GetByTenantID(ctx context.Context, tenantID string) (*message.WhatsAppSession, error)

	// GetTenantIDBySessionUUID resolve o UUID interno do OpenWA (campo "id" da API)
	// para o tenantID do sistema. Necessário porque os eventos webhook usam
	// sessionId = UUID interno, não o "name" (tenantID).
	// Retorna ErrWhatsAppSessionNotFound quando não há linha para o UUID.
	GetTenantIDBySessionUUID(ctx context.Context, sessionUUID string) (string, error)

	// Upsert insere ou atualiza a sessão do tenant (ON CONFLICT DO UPDATE).
	// Atualiza: session_uuid, phone, push_name, status, webhook_id,
	// connected_at, disconnected_at.
	Upsert(ctx context.Context, sess *message.WhatsAppSession) error

	// Delete remove a linha do tenant (desconexão permanente).
	Delete(ctx context.Context, tenantID string) error
}

// ErrWhatsAppSessionNotFound é o sentinel de "sessão não existe para o tenant".
var ErrWhatsAppSessionNotFound = errors.New("whatsapp session not found")

// WhatsAppSessionCounter permite ler o snapshot de sessões atualmente conectadas.
type WhatsAppSessionCounter interface {
	CountConnected(ctx context.Context) (int64, error)
}

// whatsAppSessionPostgresRepository implementa WhatsAppSessionRepository.
type whatsAppSessionPostgresRepository struct {
	db *database.PostgresDB
}

// NewWhatsAppSessionPostgresRepository cria o repositório com a conexão Postgres
// compartilhada do toca-comm.
func NewWhatsAppSessionPostgresRepository(db *database.PostgresDB) WhatsAppSessionRepository {
	return &whatsAppSessionPostgresRepository{db: db}
}

// GetByTenantID busca a sessão do tenant no Postgres.
func (r *whatsAppSessionPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (*message.WhatsAppSession, error) {
	const q = `
		SELECT
			id, tenant_id,
			COALESCE(session_uuid, ''),
			COALESCE(phone, ''),
			COALESCE(push_name, ''),
			status,
			COALESCE(webhook_id, ''),
			connected_at,
			disconnected_at,
			created_at,
			updated_at
		FROM comm.whatsapp_sessions
		WHERE tenant_id = $1
		LIMIT 1`

	row := r.db.QueryRowContext(ctx, q, tenantID)

	var sess message.WhatsAppSession
	err := row.Scan(
		&sess.ID,
		&sess.TenantID,
		&sess.SessionUUID,
		&sess.Phone,
		&sess.PushName,
		&sess.Status,
		&sess.WebhookID,
		&sess.ConnectedAt,
		&sess.DisconnectedAt,
		&sess.CreatedAt,
		&sess.UpdatedAt,
	)
	if database.IsNoRows(err) {
		return nil, ErrWhatsAppSessionNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("whatsapp_session.get_by_tenant: %w", err)
	}
	return &sess, nil
}

// Upsert insere ou atualiza a sessão OpenWA do tenant.
// Usa ON CONFLICT (tenant_id) DO UPDATE para garantir idempotência.
// session_uuid é preservado se o novo valor for NULL (não sobrescreve com NULL).
func (r *whatsAppSessionPostgresRepository) Upsert(ctx context.Context, sess *message.WhatsAppSession) error {
	const q = `
		INSERT INTO comm.whatsapp_sessions (
			tenant_id, session_uuid, phone, push_name, status,
			webhook_id, connected_at, disconnected_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		ON CONFLICT (tenant_id) DO UPDATE SET
			session_uuid    = COALESCE(EXCLUDED.session_uuid, comm.whatsapp_sessions.session_uuid),
			phone           = COALESCE(EXCLUDED.phone, comm.whatsapp_sessions.phone),
			push_name       = COALESCE(EXCLUDED.push_name, comm.whatsapp_sessions.push_name),
			status          = EXCLUDED.status,
			webhook_id      = COALESCE(EXCLUDED.webhook_id, comm.whatsapp_sessions.webhook_id),
			connected_at    = COALESCE(EXCLUDED.connected_at, comm.whatsapp_sessions.connected_at),
			disconnected_at = EXCLUDED.disconnected_at,
			updated_at      = now()`

	nullableStr := func(s string) interface{} {
		if s == "" {
			return nil
		}
		return s
	}

	_, err := r.db.ExecContext(ctx, q,
		sess.TenantID,
		nullableStr(sess.SessionUUID),
		nullableStr(sess.Phone),
		nullableStr(sess.PushName),
		sess.Status,
		nullableStr(sess.WebhookID),
		nullableTime(sess.ConnectedAt),
		nullableTime(sess.DisconnectedAt),
	)
	if err != nil {
		return fmt.Errorf("whatsapp_session.upsert (tenant=%s): %w", sess.TenantID, err)
	}
	return nil
}

// CountConnected retorna o total de sessões atualmente conectadas (para snapshot do gauge).
func (r *whatsAppSessionPostgresRepository) CountConnected(ctx context.Context) (int64, error) {
	var count int64
	err := r.db.QueryServiceRow(ctx, `SELECT COUNT(1) FROM comm.whatsapp_sessions WHERE status = 'CONNECTED'`).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("whatsapp_session.count_connected: %w", err)
	}
	return count, nil
}

// GetTenantIDBySessionUUID resolve o UUID interno do OpenWA para o tenantID do sistema.
// O OpenWA envia sessionId = UUID interno nos eventos webhook; esta query
// converte para o tenantID que o sistema usa como chave de roteamento.
// Roda no pool de serviço (QueryServiceRow) porque webhooks chegam sem JWT e a
// política RLS de comm.whatsapp_sessions exige claim de tenant no pool de app.
func (r *whatsAppSessionPostgresRepository) GetTenantIDBySessionUUID(ctx context.Context, sessionUUID string) (string, error) {
	const q = `
		SELECT tenant_id::text
		FROM comm.whatsapp_sessions
		WHERE session_uuid = $1
		LIMIT 1`

	var tenantID string
	err := r.db.QueryServiceRow(ctx, q, sessionUUID).Scan(&tenantID)
	if database.IsNoRows(err) {
		return "", ErrWhatsAppSessionNotFound
	}
	if err != nil {
		return "", fmt.Errorf("whatsapp_session.get_tenant_by_uuid (uuid=%s): %w", sessionUUID, err)
	}
	return tenantID, nil
}

// Delete remove a linha do tenant (desconexão permanente).
func (r *whatsAppSessionPostgresRepository) Delete(ctx context.Context, tenantID string) error {
	const q = `DELETE FROM comm.whatsapp_sessions WHERE tenant_id = $1`
	_, err := r.db.ExecContext(ctx, q, tenantID)
	if err != nil {
		return fmt.Errorf("whatsapp_session.delete (tenant=%s): %w", tenantID, err)
	}
	return nil
}

// nullableTime converte *time.Time para interface{} (nil quando ponteiro é nil).
func nullableTime(t *time.Time) interface{} {
	if t == nil {
		return nil
	}
	return *t
}
