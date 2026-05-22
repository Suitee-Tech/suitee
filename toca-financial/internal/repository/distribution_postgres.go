package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/distribution"
)

// --- Distribution repository -------------------------------------------------

type distributionPostgresRepository struct {
	db *database.PostgresDB
}

func NewDistributionPostgresRepository(db *database.PostgresDB) distribution.DistributionRepository {
	return &distributionPostgresRepository{db: db}
}

func (r *distributionPostgresRepository) Create(ctx context.Context, d *distribution.Distribution) error {
	d.CreatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	query := `INSERT INTO financial.distributions (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, d.ID, d.TenantID, string(metadata)).Scan(&d.CreatedAt)
}

func (r *distributionPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*distribution.Distribution, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx,
		"SELECT metadata FROM financial.distributions WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
		id, tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("distribution lookup failed: %w", err)
	}
	var d distribution.Distribution
	if err := json.Unmarshal(metadata, &d); err != nil {
		return nil, err
	}
	return &d, nil
}

func (r *distributionPostgresRepository) Update(ctx context.Context, d *distribution.Distribution) error {
	d.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(d)
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.distributions SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3",
		string(metadata), d.ID, d.TenantID)
	return err
}

func (r *distributionPostgresRepository) List(ctx context.Context, tenantID, kind, status string, limit, offset int64) ([]*distribution.Distribution, int64, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if kind != "" {
		where = append(where, fmt.Sprintf("(metadata->>'kind') = $%d", argN))
		args = append(args, kind)
		argN++
	}
	if status != "" {
		where = append(where, fmt.Sprintf("(metadata->>'status') = $%d", argN))
		args = append(args, status)
		argN++
	}
	whereSQL := "WHERE " + strings.Join(where, " AND ")

	var total int64
	if err := r.db.QueryRowContext(ctx, "SELECT COUNT(1) FROM financial.distributions "+whereSQL, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, limit, offset)
	query := fmt.Sprintf("SELECT metadata FROM financial.distributions %s ORDER BY created_at DESC LIMIT $%d OFFSET $%d", whereSQL, argN, argN+1)
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*distribution.Distribution, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var d distribution.Distribution
		if err := json.Unmarshal(metadata, &d); err != nil {
			return nil, 0, err
		}
		out = append(out, &d)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// --- RoyaltyAgreement repository ---------------------------------------------

type royaltyAgreementPostgresRepository struct {
	db *database.PostgresDB
}

func NewRoyaltyAgreementPostgresRepository(db *database.PostgresDB) distribution.RoyaltyAgreementRepository {
	return &royaltyAgreementPostgresRepository{db: db}
}

func (r *royaltyAgreementPostgresRepository) Create(ctx context.Context, a *distribution.RoyaltyAgreement) error {
	a.CreatedAt = time.Now()
	metadata, _ := json.Marshal(a)
	query := `INSERT INTO financial.royalty_agreements (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, a.ID, a.TenantID, string(metadata)).Scan(&a.CreatedAt)
}

func (r *royaltyAgreementPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*distribution.RoyaltyAgreement, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx,
		"SELECT metadata FROM financial.royalty_agreements WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
		id, tenantID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("royalty agreement lookup failed: %w", err)
	}
	var a distribution.RoyaltyAgreement
	if err := json.Unmarshal(metadata, &a); err != nil {
		return nil, err
	}
	return &a, nil
}

func (r *royaltyAgreementPostgresRepository) Update(ctx context.Context, a *distribution.RoyaltyAgreement) error {
	a.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(a)
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.royalty_agreements SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3",
		string(metadata), a.ID, a.TenantID)
	return err
}

func (r *royaltyAgreementPostgresRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*distribution.RoyaltyAgreement, int64, error) {
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	var total int64
	if err := r.db.QueryRowContext(ctx,
		"SELECT COUNT(1) FROM financial.royalty_agreements WHERE tenant_id = $1 AND deleted_at IS NULL",
		tenantID).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata FROM financial.royalty_agreements
		WHERE tenant_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC LIMIT $2 OFFSET $3`, tenantID, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	out := make([]*distribution.RoyaltyAgreement, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, 0, err
		}
		var a distribution.RoyaltyAgreement
		if err := json.Unmarshal(metadata, &a); err != nil {
			return nil, 0, err
		}
		out = append(out, &a)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// ListDue returns active agreements across all tenants whose next run is due.
// It uses the service connection so the scheduler sees every tenant's rows.
func (r *royaltyAgreementPostgresRepository) ListDue(ctx context.Context) ([]*distribution.RoyaltyAgreement, error) {
	rows, err := r.db.QueryServiceRows(ctx, `
		SELECT metadata FROM financial.royalty_agreements
		WHERE deleted_at IS NULL
		  AND (metadata->>'active')::boolean = true
		  AND (metadata->>'next_run_at')::timestamptz <= now()
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*distribution.RoyaltyAgreement, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var a distribution.RoyaltyAgreement
		if err := json.Unmarshal(metadata, &a); err != nil {
			return nil, err
		}
		out = append(out, &a)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}
