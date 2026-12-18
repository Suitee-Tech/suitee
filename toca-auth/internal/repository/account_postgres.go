package repository

import (
	"context"
	"encoding/json"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca/pkg/database"
)

type accountPostgresRepository struct {
	db *database.PostgresDB
}

func NewAccountPostgresRepository(db *database.PostgresDB) account.Repository {
	return &accountPostgresRepository{db: db}
}

// NewAccountServicePostgresRepository returns the pre-authentication
// (service-role) surface of the account store. See account.ServiceRepository.
func NewAccountServicePostgresRepository(db *database.PostgresDB) account.ServiceRepository {
	return &accountPostgresRepository{db: db}
}

func (r *accountPostgresRepository) Create(ctx context.Context, acc *account.Account) error {
	if acc.ID == "" {
		acc.ID = uuid.NewString()
		if acc.Individual != nil && acc.Individual.ID == "" {
			acc.Individual.ID = acc.ID
		}
	}
	acc.CreatedAt = time.Now()
	acc.UpdatedAt = time.Now()

	metadata, _ := json.Marshal(acc)
	query := `INSERT INTO toca_auth.accounts (id, metadata) VALUES ($1, $2)`
	_, err := r.db.ExecContext(ctx, query, acc.ID, string(metadata))
	return err
}

func scanAccountMetadata(metadata []byte, err error) (*account.Account, error) {
	if err != nil {
		if database.IsNoRows(err) {
			return nil, nil
		}
		return nil, err
	}
	var acc account.Account
	if err := json.Unmarshal(metadata, &acc); err != nil {
		return nil, err
	}
	return &acc, nil
}

func digitsOnly(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsDigit(r) {
			return r
		}
		return -1
	}, s)
}

const companyByTaxIDOrEmailSQL = `
	SELECT metadata
	FROM toca_auth.accounts
	WHERE metadata->>'Type' = 'company'
	  AND (
			($1 <> '' AND regexp_replace(COALESCE(metadata->'Company'->>'TaxID', ''), '\D', '', 'g') = $1)
		 OR ($2 <> '' AND lower(COALESCE(metadata->'Company'->>'Email', '')) = lower($2))
	  )
	LIMIT 1
`

func (r *accountPostgresRepository) GetByID(ctx context.Context, id string) (*account.Account, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM toca_auth.accounts WHERE id = $1", id).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

// GetByIDForUpdate locks the account row inside an active transaction to
// serialize concurrent Company.Members mutations. Outside a transaction it
// falls back to GetByID.
func (r *accountPostgresRepository) GetByIDForUpdate(ctx context.Context, id string) (*account.Account, error) {
	q := "SELECT metadata FROM toca_auth.accounts WHERE id = $1"
	if database.TxFromCtx(ctx) != nil {
		q += " FOR UPDATE"
	}
	var metadata []byte
	err := r.db.QueryRowContext(ctx, q, id).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

func (r *accountPostgresRepository) Update(ctx context.Context, acc *account.Account) error {
	acc.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(acc)
	_, err := r.db.ExecContext(ctx, "UPDATE toca_auth.accounts SET metadata = $1 WHERE id = $2", string(metadata), acc.ID)
	return err
}

func (r *accountPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM toca_auth.accounts WHERE id = $1", id)
	return err
}

func (r *accountPostgresRepository) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	rows, err := r.db.QueryContext(ctx, companiesByMemberIDSQL, memberID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []*account.Account
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var acc account.Account
		_ = json.Unmarshal(metadata, &acc)
		out = append(out, &acc)
	}
	return out, rows.Err()
}

// GetCompaniesByMemberIDService queries company memberships via the service-role pool
// (BYPASSRLS) during pre-authentication flows before a tenant JWT exists.
func (r *accountPostgresRepository) GetCompaniesByMemberIDService(ctx context.Context, memberID string) ([]*account.Account, error) {
	if database.ServiceTxFromCtx(ctx) || (r.db.ServicePool == nil && r.db.GetPool() == nil) {
		return r.GetCompaniesByMemberID(ctx, memberID)
	}
	rows, err := r.db.QueryServiceRows(ctx, companiesByMemberIDSQL, memberID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []*account.Account
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var acc account.Account
		_ = json.Unmarshal(metadata, &acc)
		out = append(out, &acc)
	}
	return out, rows.Err()
}

const companiesByMemberIDSQL = `
	SELECT metadata
	FROM toca_auth.accounts a
	WHERE a.metadata->>'Type' = 'company'
	  AND EXISTS (
			SELECT 1
			FROM jsonb_array_elements(
				CASE
					WHEN jsonb_typeof(a.metadata->'Company'->'Members') = 'array' THEN a.metadata->'Company'->'Members'
					ELSE '[]'::jsonb
				END
			) m
			WHERE m->>'account_id' = $1
	  )
`

func (r *accountPostgresRepository) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	cleanTaxID := digitsOnly(taxID)
	cleanEmail := strings.TrimSpace(email)
	if cleanTaxID == "" && cleanEmail == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryRowContext(ctx, companyByTaxIDOrEmailSQL, cleanTaxID, cleanEmail).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

// GetCompanyByTaxIDOrEmailService queries toca_auth.accounts on the service-role
// pool (BYPASSRLS) for duplicate-CNPJ checks and partner lookups across tenants.
func (r *accountPostgresRepository) GetCompanyByTaxIDOrEmailService(ctx context.Context, taxID, email string) (*account.Account, error) {
	if database.ServiceTxFromCtx(ctx) || (r.db.ServicePool == nil && r.db.GetPool() == nil) {
		return r.GetCompanyByTaxIDOrEmail(ctx, taxID, email)
	}
	cleanTaxID := digitsOnly(taxID)
	cleanEmail := strings.TrimSpace(email)
	if cleanTaxID == "" && cleanEmail == "" {
		return nil, nil
	}
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, companyByTaxIDOrEmailSQL, cleanTaxID, cleanEmail).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

func (r *accountPostgresRepository) GetByIndividualEmail(ctx context.Context, email string) (*account.Account, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM toca_auth.accounts
		WHERE metadata->>'Type' = 'individual'
		  AND lower(metadata->'Individual'->>'Email') = lower($1)
		LIMIT 1
	`, email).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

func (r *accountPostgresRepository) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM toca_auth.accounts
		WHERE metadata->>'Type' = 'individual'
		  AND (metadata->'Individual'->>'Phone') = $1
		LIMIT 1
	`, phone).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

// ── Service-role (pre-authentication) variants ────────────────────────
// These run on the service pool (toca_service, BYPASSRLS) because the
// caller has no JWT and the tenant-scoped pool would be RLS-denied.

func (r *accountPostgresRepository) CreateService(ctx context.Context, acc *account.Account) error {
	if acc.ID == "" {
		acc.ID = uuid.NewString()
		if acc.Individual != nil && acc.Individual.ID == "" {
			acc.Individual.ID = acc.ID
		}
	}
	acc.CreatedAt = time.Now()
	acc.UpdatedAt = time.Now()

	metadata, _ := json.Marshal(acc)
	query := `INSERT INTO toca_auth.accounts (id, metadata) VALUES ($1, $2)`
	return r.db.ExecService(ctx, query, acc.ID, string(metadata))
}

func (r *accountPostgresRepository) GetByIDService(ctx context.Context, id string) (*account.Account, error) {
	var metadata []byte
	var err error
	if database.ServiceTxFromCtx(ctx) {
		err = r.db.QueryRowContext(ctx, "SELECT metadata FROM toca_auth.accounts WHERE id = $1", id).Scan(&metadata)
	} else {
		err = r.db.QueryServiceRow(ctx, "SELECT metadata FROM toca_auth.accounts WHERE id = $1", id).Scan(&metadata)
	}
	return scanAccountMetadata(metadata, err)
}

// GetByIDForUpdateService locks the account row inside an active service-role
// transaction to serialize concurrent invitation/membership updates.
func (r *accountPostgresRepository) GetByIDForUpdateService(ctx context.Context, id string) (*account.Account, error) {
	if database.ServiceTxFromCtx(ctx) {
		var metadata []byte
		err := r.db.QueryRowContext(ctx, "SELECT metadata FROM toca_auth.accounts WHERE id = $1 FOR UPDATE", id).Scan(&metadata)
		return scanAccountMetadata(metadata, err)
	}
	return r.GetByIDService(ctx, id)
}

// GetByIDsService fetches multiple accounts in a single service-pool query to
// avoid N+1 fan-outs when rendering company members and user groups.
func (r *accountPostgresRepository) GetByIDsService(ctx context.Context, ids []string) (map[string]*account.Account, error) {
	out := make(map[string]*account.Account, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	const q = "SELECT id::text, metadata FROM toca_auth.accounts WHERE id::text = ANY($1)"
	if database.ServiceTxFromCtx(ctx) || (r.db.ServicePool == nil && r.db.GetPool() == nil) {
		rows, err := r.db.QueryContext(ctx, q, ids)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			var metadata []byte
			if err := rows.Scan(&id, &metadata); err != nil {
				return nil, err
			}
			var acc account.Account
			_ = json.Unmarshal(metadata, &acc)
			out[id] = &acc
		}
		return out, rows.Err()
	}
	rows, err := r.db.QueryServiceRows(ctx, q, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var metadata []byte
		if err := rows.Scan(&id, &metadata); err != nil {
			return nil, err
		}
		var acc account.Account
		_ = json.Unmarshal(metadata, &acc)
		out[id] = &acc
	}
	return out, rows.Err()
}

func (r *accountPostgresRepository) GetByIndividualEmailService(ctx context.Context, email string) (*account.Account, error) {
	if database.ServiceTxFromCtx(ctx) {
		return r.GetByIndividualEmail(ctx, email)
	}
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata
		FROM toca_auth.accounts
		WHERE metadata->>'Type' = 'individual'
		  AND lower(metadata->'Individual'->>'Email') = lower($1)
		LIMIT 1
	`, email).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

func (r *accountPostgresRepository) GetByIndividualPhoneService(ctx context.Context, phone string) (*account.Account, error) {
	if database.ServiceTxFromCtx(ctx) {
		return r.GetByIndividualPhone(ctx, phone)
	}
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, `
		SELECT metadata
		FROM toca_auth.accounts
		WHERE metadata->>'Type' = 'individual'
		  AND (metadata->'Individual'->>'Phone') = $1
		LIMIT 1
	`, phone).Scan(&metadata)
	return scanAccountMetadata(metadata, err)
}

func (r *accountPostgresRepository) UpdateService(ctx context.Context, acc *account.Account) error {
	acc.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(acc)
	const q = "UPDATE toca_auth.accounts SET metadata = $1 WHERE id = $2"
	if database.ServiceTxFromCtx(ctx) {
		_, err := r.db.ExecContext(ctx, q, string(metadata), acc.ID)
		return err
	}
	return r.db.ExecService(ctx, q, string(metadata), acc.ID)
}

func (r *accountPostgresRepository) DeleteService(ctx context.Context, id string) error {
	return r.db.ExecService(ctx, "DELETE FROM toca_auth.accounts WHERE id = $1", id)
}
