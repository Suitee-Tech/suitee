package repository

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/oginoino/toca-core/internal/domain/core/partnership"
	"github.com/oginoino/toca/pkg/database"
)

type partnershipPostgresRepository struct {
	db *database.PostgresDB
}

func NewPartnershipPostgresRepository(db *database.PostgresDB) PartnershipRepository {
	return &partnershipPostgresRepository{db: db}
}

func (r *partnershipPostgresRepository) Create(ctx context.Context, p *partnership.Partnership) error {
	metadata, _ := json.Marshal(p)
	query := `INSERT INTO core.partnerships (id, requester_id, target_id, status, metadata) VALUES ($1, $2, $3, $4, $5) RETURNING created_at`
	// Fallback de ID se necessário, mas idealmente seria preenchido na domain ou serializado
	err := r.db.QueryRowContext(ctx, query, p.ID, p.RequesterID, p.TargetID, p.Status, metadata).Scan(&p.CreatedAt)
	return err
}

func (r *partnershipPostgresRepository) GetByID(ctx context.Context, id string) (*partnership.Partnership, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.partnerships WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, err
	}
	var p partnership.Partnership
	json.Unmarshal(metadata, &p)
	return &p, nil
}

func (r *partnershipPostgresRepository) GetByRequesterID(ctx context.Context, requesterID string) ([]*partnership.Partnership, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *partnershipPostgresRepository) GetByTargetID(ctx context.Context, targetID string) ([]*partnership.Partnership, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *partnershipPostgresRepository) List(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *partnershipPostgresRepository) Update(ctx context.Context, p *partnership.Partnership) error {
	metadata, _ := json.Marshal(p)
	_, err := r.db.ExecContext(ctx, "UPDATE core.partnerships SET status = $1, metadata = $2 WHERE id = $3", p.Status, metadata, p.ID)
	return err
}

func (r *partnershipPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM core.partnerships WHERE id = $1", id)
	return err
}

func (r *partnershipPostgresRepository) AddAuditLog(ctx context.Context, id string, log partnership.AuditLog) error {
	return fmt.Errorf("not implemented in postgres pilot")
}
