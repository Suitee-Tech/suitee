package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca/pkg/database"
)

type invitationPostgresRepository struct {
	db *database.PostgresDB
}

func NewInvitationPostgresRepository(db *database.PostgresDB) invitation.Repository {
	return &invitationPostgresRepository{db: db}
}

func (r *invitationPostgresRepository) Create(ctx context.Context, invite *invitation.Invitation) error {
	invite.CreatedAt = time.Now()
	metadata, _ := json.Marshal(invite)
	query := `INSERT INTO auth.invitations (id, company_id, email, token, status, metadata) VALUES ($1, $2, $3, $4, $5, $6)`
	_, err := r.db.ExecContext(ctx, query, invite.ID, invite.CompanyID, invite.Email, invite.Token, invite.Status, metadata)
	return err
}

func (r *invitationPostgresRepository) GetByToken(ctx context.Context, token string) (*invitation.Invitation, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM auth.invitations WHERE token = $1", token).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var invite invitation.Invitation
	json.Unmarshal(metadata, &invite)
	return &invite, nil
}

func (r *invitationPostgresRepository) GetByEmailAndCompany(ctx context.Context, email, companyID string) (*invitation.Invitation, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM auth.invitations WHERE email = $1 AND company_id = $2 AND status = 'pending'", email, companyID).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var invite invitation.Invitation
	json.Unmarshal(metadata, &invite)
	return &invite, nil
}

func (r *invitationPostgresRepository) UpdateStatus(ctx context.Context, id, status string) error {
	_, err := r.db.ExecContext(ctx, "UPDATE auth.invitations SET status = $1, metadata = jsonb_set(metadata, '{status}', to_jsonb($1::text)) WHERE id = $2", status, id)
	return err
}

func (r *invitationPostgresRepository) ListByCompany(ctx context.Context, companyID string) ([]*invitation.Invitation, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
