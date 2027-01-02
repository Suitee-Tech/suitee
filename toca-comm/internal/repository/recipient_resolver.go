package repository

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/database"
)

// EmailRecipientResolver resolve o e-mail de um destinatário de notificação
// transacional a partir da identidade mista do domínio: corretor
// (crm.brokers), conta de operador/cliente do portal (toca_auth.accounts) e
// lead (crm.leads). Usa o service pool (BYPASSRLS) porque os consumidores de
// eventos rodam sem JWT e o destinatário pode ser de outro tenant do chamador.
type EmailRecipientResolver interface {
	// ParticipantEmailByID devolve o e-mail associado à identidade, nesta
	// ordem: corretor (id em crm.brokers) → conta (id em toca_auth.accounts).
	// Devolve "" quando não encontra e-mail.
	ParticipantEmailByID(ctx context.Context, tenantID, participantID string) (string, error)
	// LeadEmailByID devolve o e-mail do lead (crm.leads). Devolve "" quando
	// não encontra.
	LeadEmailByID(ctx context.Context, tenantID, leadID string) (string, error)
}

// RecipientPhoneResolver resolve o telefone de uma conta/corretor do tenant para
// notificações WhatsApp (crm.brokers → toca_auth.accounts do mesmo tenant).
type RecipientPhoneResolver interface {
	ParticipantPhoneByID(ctx context.Context, tenantID, participantID string) (string, error)
}

type emailRecipientPostgresResolver struct {
	db *database.PostgresDB
}

func NewEmailRecipientPostgresResolver(db *database.PostgresDB) EmailRecipientResolver {
	return &emailRecipientPostgresResolver{db: db}
}

func NewRecipientPhonePostgresResolver(db *database.PostgresDB) RecipientPhoneResolver {
	return &emailRecipientPostgresResolver{db: db}
}

func (r *emailRecipientPostgresResolver) ParticipantEmailByID(ctx context.Context, tenantID, participantID string) (string, error) {
	if tenantID == "" || participantID == "" {
		return "", fmt.Errorf("tenant_id and participant_id are required")
	}
	if r.db == nil || r.db.ServicePool == nil {
		// Sem DB wired (testes) não há como resolver — devolve vazio.
		return "", nil
	}
	var email string
	err := r.db.ServicePool.QueryRow(ctx, `
		SELECT COALESCE(
			(SELECT NULLIF(metadata->>'Email', '')
			   FROM crm.brokers
			  WHERE tenant_id = $1 AND id::text = $2 AND deleted_at IS NULL
			  LIMIT 1),
			(SELECT COALESCE(NULLIF(a.metadata->'Individual'->>'Email', ''),
			                 NULLIF(a.metadata->>'Email', ''), '')
			   FROM toca_auth.accounts a
			   JOIN toca_auth.accounts comp ON comp.id::text = $1
			  WHERE a.id::text = $2
			    AND EXISTS (
			      SELECT 1 FROM jsonb_array_elements(COALESCE(comp.metadata->'Company'->'Members', '[]'::jsonb)) m
			       WHERE COALESCE(NULLIF(m->>'account_id', ''), m->>'AccountID') = $2
			         AND COALESCE(m->>'is_active', 'true') <> 'false'
			    )
			  LIMIT 1),
			''
		)
	`, tenantID, participantID).Scan(&email)
	if err != nil {
		return "", fmt.Errorf("resolve participant email: %w", err)
	}
	return email, nil
}

func (r *emailRecipientPostgresResolver) ParticipantPhoneByID(ctx context.Context, tenantID, participantID string) (string, error) {
	if tenantID == "" || participantID == "" {
		return "", fmt.Errorf("tenant_id and participant_id are required")
	}
	if r.db == nil || r.db.ServicePool == nil {
		return "", nil
	}
	var phone string
	err := r.db.ServicePool.QueryRow(ctx, `
		SELECT COALESCE(
			(SELECT NULLIF(metadata->>'Phone', '')
			   FROM crm.brokers
			  WHERE tenant_id = $1 AND id::text = $2 AND deleted_at IS NULL
			  LIMIT 1),
			(SELECT COALESCE(NULLIF(a.metadata->'Individual'->>'Phone', ''),
			                 NULLIF(a.metadata->>'Phone', ''), '')
			   FROM toca_auth.accounts a
			   JOIN toca_auth.accounts comp ON comp.id::text = $1
			  WHERE a.id::text = $2
			    AND EXISTS (
			      SELECT 1 FROM jsonb_array_elements(COALESCE(comp.metadata->'Company'->'Members', '[]'::jsonb)) m
			       WHERE COALESCE(NULLIF(m->>'account_id', ''), m->>'AccountID') = $2
			         AND COALESCE(m->>'is_active', 'true') <> 'false'
			    )
			  LIMIT 1),
			''
		)
	`, tenantID, participantID).Scan(&phone)
	if err != nil {
		return "", fmt.Errorf("resolve participant phone: %w", err)
	}
	return phone, nil
}

func (r *emailRecipientPostgresResolver) LeadEmailByID(ctx context.Context, tenantID, leadID string) (string, error) {
	if tenantID == "" || leadID == "" {
		return "", fmt.Errorf("tenant_id and lead_id are required")
	}
	if r.db == nil || r.db.ServicePool == nil {
		return "", nil
	}
	var email string
	err := r.db.ServicePool.QueryRow(ctx, `
		SELECT COALESCE(metadata->>'Email', '')
		FROM crm.leads
		WHERE tenant_id = $1 AND id::text = $2 AND deleted_at IS NULL
		LIMIT 1
	`, tenantID, leadID).Scan(&email)
	if err != nil {
		return "", fmt.Errorf("resolve lead email: %w", err)
	}
	return email, nil
}

// LeadAccountIDByID resolves the portal AccountID linked to a CRM lead so
// financial event consumers never pass raw lead UUIDs as account_id targets.
func (r *emailRecipientPostgresResolver) LeadAccountIDByID(ctx context.Context, tenantID, leadID string) (string, error) {
	if tenantID == "" || leadID == "" {
		return "", nil
	}
	if r.db == nil || r.db.ServicePool == nil {
		return "", nil
	}
	var accountID string
	err := r.db.ServicePool.QueryRow(ctx, `
		SELECT COALESCE(NULLIF(metadata->>'AccountID', ''), NULLIF(metadata->>'account_id', ''), '')
		FROM crm.leads
		WHERE tenant_id = $1 AND id::text = $2 AND deleted_at IS NULL
		LIMIT 1
	`, tenantID, leadID).Scan(&accountID)
	if err != nil {
		return "", fmt.Errorf("resolve lead account_id: %w", err)
	}
	return accountID, nil
}
