package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca/pkg/database"
)

type credentialPostgresRepository struct {
	db *database.PostgresDB
}

func NewCredentialPostgresRepository(db *database.PostgresDB) auth.Repository {
	return &credentialPostgresRepository{db: db}
}

// NewCredentialServicePostgresRepository returns the pre-authentication
// (service-role) surface of the credential store. See auth.ServiceRepository.
func NewCredentialServicePostgresRepository(db *database.PostgresDB) auth.ServiceRepository {
	return &credentialPostgresRepository{db: db}
}

func normalizeCredentialForPersist(cred *auth.Credential) {
	if cred == nil {
		return
	}
	// Como PasswordHash usa json:"-", garantimos que PasswordConfigured seja explícito antes do marshal.
	if cred.PasswordConfigured == nil && cred.PasswordHash == "passwordless" {
		configured := false
		cred.PasswordConfigured = &configured
	}
}

func (r *credentialPostgresRepository) Create(ctx context.Context, cred *auth.Credential) error {
	if cred.ID == "" {
		cred.ID = uuid.NewString()
	}
	cred.CreatedAt = time.Now()
	cred.UpdatedAt = time.Now()
	normalizeCredentialForPersist(cred)

	existing, _ := r.GetByEmail(ctx, cred.Email)
	if existing != nil {
		return errors.New("email already exists")
	}

	metadata, _ := json.Marshal(cred)
	query := `INSERT INTO toca_auth.credentials (id, email, account_id, metadata) VALUES ($1, $2, $3, $4)`
	_, err := r.db.ExecContext(ctx, query, cred.ID, cred.Email, cred.AccountID, string(metadata))
	return err
}

func (r *credentialPostgresRepository) GetByEmail(ctx context.Context, email string) (*auth.Credential, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM toca_auth.credentials WHERE email = $1", email).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var cred auth.Credential
	_ = json.Unmarshal(metadata, &cred)
	return &cred, nil
}

func (r *credentialPostgresRepository) GetByAccountID(ctx context.Context, accountID string) (*auth.Credential, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM toca_auth.credentials WHERE account_id = $1", accountID).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var cred auth.Credential
	_ = json.Unmarshal(metadata, &cred)
	return &cred, nil
}

func (r *credentialPostgresRepository) UpdatePassword(ctx context.Context, email, passwordHash string) error {
	cred, err := r.GetByEmail(ctx, email)
	if err != nil || cred == nil {
		return fmt.Errorf("credential not found")
	}
	cred.PasswordHash = passwordHash
	cred.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(cred)
	_, err = r.db.ExecContext(ctx, "UPDATE toca_auth.credentials SET metadata = $1 WHERE email = $2", string(metadata), email)
	return err
}

func (r *credentialPostgresRepository) VerifyEmail(ctx context.Context, email string) error {
	cred, err := r.GetByEmail(ctx, email)
	if err != nil || cred == nil {
		return fmt.Errorf("credential not found")
	}
	cred.IsVerified = true
	cred.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(cred)
	_, err = r.db.ExecContext(ctx, "UPDATE toca_auth.credentials SET metadata = $1 WHERE email = $2", string(metadata), email)
	return err
}

// ── Service-role (pre-authentication) variants ────────────────────────

func (r *credentialPostgresRepository) CreateService(ctx context.Context, cred *auth.Credential) error {
	if cred.ID == "" {
		cred.ID = uuid.NewString()
	}
	cred.CreatedAt = time.Now()
	cred.UpdatedAt = time.Now()
	normalizeCredentialForPersist(cred)

	metadata, _ := json.Marshal(cred)
	query := `INSERT INTO toca_auth.credentials (id, email, account_id, metadata) VALUES ($1, $2, $3, $4)`
	return r.db.ExecService(ctx, query, cred.ID, cred.Email, cred.AccountID, string(metadata))
}

func (r *credentialPostgresRepository) GetByEmailService(ctx context.Context, email string) (*auth.Credential, error) {
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, "SELECT metadata FROM toca_auth.credentials WHERE email = $1", email).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var cred auth.Credential
	_ = json.Unmarshal(metadata, &cred)
	return &cred, nil
}

func (r *credentialPostgresRepository) GetByAccountIDService(ctx context.Context, accountID string) (*auth.Credential, error) {
	var metadata []byte
	err := r.db.QueryServiceRow(ctx, "SELECT metadata FROM toca_auth.credentials WHERE account_id = $1", accountID).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var cred auth.Credential
	_ = json.Unmarshal(metadata, &cred)
	return &cred, nil
}

// GetByAccountIDsService fetches credentials for multiple account IDs in a
// single query on the service pool to avoid N+1 round-trips in member lists.
func (r *credentialPostgresRepository) GetByAccountIDsService(ctx context.Context, accountIDs []string) (map[string]*auth.Credential, error) {
	out := make(map[string]*auth.Credential, len(accountIDs))
	if len(accountIDs) == 0 {
		return out, nil
	}
	rows, err := r.db.QueryServiceRows(ctx, "SELECT account_id::text, metadata FROM toca_auth.credentials WHERE account_id::text = ANY($1)", accountIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var accountID string
		var metadata []byte
		if err := rows.Scan(&accountID, &metadata); err != nil {
			return nil, err
		}
		var cred auth.Credential
		_ = json.Unmarshal(metadata, &cred)
		out[accountID] = &cred
	}
	return out, rows.Err()
}

// VerifyEmailService marca is_verified=true no registro de credencial usando o
// pool com BYPASSRLS (necessário em fluxos pré-autenticação como verificação
// de código e recuperação de senha).
func (r *credentialPostgresRepository) VerifyEmailService(ctx context.Context, email string) error {
	cred, err := r.GetByEmailService(ctx, email)
	if err != nil || cred == nil {
		return fmt.Errorf("credential not found")
	}
	cred.IsVerified = true
	cred.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(cred)
	return r.db.ExecService(ctx, "UPDATE toca_auth.credentials SET metadata = $1 WHERE email = $2", string(metadata), email)
}

// UpdateCredentialService persiste alterações de estado de segurança/2FA/password_configured no registro de credencial.
func (r *credentialPostgresRepository) UpdateCredentialService(ctx context.Context, cred *auth.Credential) error {
	if cred == nil || cred.Email == "" {
		return fmt.Errorf("credential is required")
	}
	cred.UpdatedAt = time.Now()
	normalizeCredentialForPersist(cred)
	metadata, err := json.Marshal(cred)
	if err != nil {
		return err
	}
	return r.db.ExecService(ctx, "UPDATE toca_auth.credentials SET metadata = $1, updated_at = NOW() WHERE email = $2", string(metadata), cred.Email)
}

// DeleteByAccountIDService remove o registro de credencial de uma conta órfã/descartada (via BYPASSRLS).
func (r *credentialPostgresRepository) DeleteByAccountIDService(ctx context.Context, accountID string) error {
	if accountID == "" {
		return nil
	}
	return r.db.ExecService(ctx, "DELETE FROM toca_auth.credentials WHERE account_id = $1", accountID)
}
