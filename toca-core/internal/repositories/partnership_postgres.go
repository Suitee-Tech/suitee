package repositories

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
	err := r.db.QueryRowContext(ctx, query, p.ID, p.RequesterID, p.TargetID, p.Status, string(metadata)).Scan(&p.CreatedAt)
	return err
}

func (r *partnershipPostgresRepository) GetByID(ctx context.Context, id string) (*partnership.Partnership, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.partnerships WHERE id = $1 AND deleted_at IS NULL", id).Scan(&metadata)
	if err != nil {
		return nil, err
	}
	var p partnership.Partnership
	_ = json.Unmarshal(metadata, &p)
	return &p, nil
}

func (r *partnershipPostgresRepository) GetByRequesterID(ctx context.Context, requesterID string) ([]*partnership.Partnership, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM core.partnerships
		WHERE requester_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
	`, requesterID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*partnership.Partnership, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var p partnership.Partnership
		if err := json.Unmarshal(metadata, &p); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *partnershipPostgresRepository) GetByTargetID(ctx context.Context, targetID string) ([]*partnership.Partnership, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM core.partnerships
		WHERE target_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
	`, targetID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*partnership.Partnership, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var p partnership.Partnership
		if err := json.Unmarshal(metadata, &p); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *partnershipPostgresRepository) List(ctx context.Context, filter map[string]interface{}) ([]*partnership.Partnership, error) {
	where := "WHERE deleted_at IS NULL"
	args := make([]any, 0)
	argN := 1

	if v, ok := filter["requester_id"]; ok {
		where += fmt.Sprintf(" AND requester_id = $%d", argN)
		args = append(args, v)
		argN++
	}
	if v, ok := filter["target_id"]; ok {
		where += fmt.Sprintf(" AND target_id = $%d", argN)
		args = append(args, v)
		argN++
	}
	if v, ok := filter["status"]; ok {
		where += fmt.Sprintf(" AND status = $%d", argN)
		args = append(args, v)
	}

	rows, err := r.db.QueryContext(ctx, "SELECT metadata FROM core.partnerships "+where+" ORDER BY created_at DESC", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*partnership.Partnership, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var p partnership.Partnership
		if err := json.Unmarshal(metadata, &p); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *partnershipPostgresRepository) Update(ctx context.Context, actorTenantID string, p *partnership.Partnership) error {
	metadata, _ := json.Marshal(p)
	_, err := r.db.ExecContext(ctx, `UPDATE core.partnerships SET status = $1, metadata = $2, updated_at = NOW()
		WHERE id = $3 AND (requester_id = $4 OR target_id = $4) AND deleted_at IS NULL`,
		p.Status, string(metadata), p.ID, actorTenantID)
	return err
}

func (r *partnershipPostgresRepository) Delete(ctx context.Context, actorTenantID, id string) error {
	_, err := r.db.ExecContext(ctx, `UPDATE core.partnerships SET deleted_at = NOW()
		WHERE id = $1 AND (requester_id = $2 OR target_id = $2) AND deleted_at IS NULL`, id, actorTenantID)
	return err
}

func (r *partnershipPostgresRepository) AddAuditLog(ctx context.Context, actorTenantID, id string, log partnership.AuditLog) error {
	b, err := json.Marshal(log)
	if err != nil {
		return err
	}
	arr := []byte("[" + string(b) + "]")
	_, err = r.db.ExecContext(ctx, `
		UPDATE core.partnerships
		SET metadata = jsonb_set(metadata, '{audit_logs}', COALESCE(metadata->'audit_logs','[]'::jsonb) || $1::jsonb, true),
		    updated_at = NOW()
		WHERE id = $2 AND (requester_id = $3 OR target_id = $3) AND deleted_at IS NULL
	`, string(arr), id, actorTenantID)
	return err
}
