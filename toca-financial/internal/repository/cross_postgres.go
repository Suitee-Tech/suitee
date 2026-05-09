package repository

import (
	"context"

	"github.com/oginoino/toca/pkg/database"
)

// CrossTenantRepository exposes minimal CRM lookups for portal-scoped flows.
// Same pilot pattern as toca-deal/cross_postgres.go and toca-core/cross_postgres.go:
// the schemas live in the same Postgres instance so we read crm.leads directly.
// Splitting modules into their own DBs would require swapping this for HTTP
// calls — but the interface stays the same.
type CrossTenantRepository interface {
	// LeadIDsForAccount returns every lead.id within the tenant whose
	// `metadata->>'account_id'` matches the given account. Used by the
	// client-portal handlers to translate the JWT's account_id into the
	// set of leads the user can act as (tenant + owner roles).
	LeadIDsForAccount(ctx context.Context, tenantID, accountID string) ([]string, error)
}

type crossPostgresRepository struct {
	db *database.PostgresDB
}

func NewCrossPostgresRepository(db *database.PostgresDB) CrossTenantRepository {
	return &crossPostgresRepository{db: db}
}

func (r *crossPostgresRepository) LeadIDsForAccount(ctx context.Context, tenantID, accountID string) ([]string, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id::text
		FROM crm.leads
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'account_id') = $2
	`, tenantID, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}
