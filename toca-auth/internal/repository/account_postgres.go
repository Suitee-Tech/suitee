package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca/pkg/database"
)

type accountPostgresRepository struct {
	db *database.PostgresDB
}

func NewAccountPostgresRepository(db *database.PostgresDB) account.Repository {
	return &accountPostgresRepository{db: db}
}

func (r *accountPostgresRepository) Create(ctx context.Context, acc *account.Account) error {
	acc.CreatedAt = time.Now()
	acc.UpdatedAt = time.Now()

	metadata, _ := json.Marshal(acc)
	query := `INSERT INTO auth.accounts (id, metadata) VALUES ($1, $2)`
	_, err := r.db.ExecContext(ctx, query, acc.ID, metadata)
	return err
}

func (r *accountPostgresRepository) GetByID(ctx context.Context, id string) (*account.Account, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM auth.accounts WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, nil
	}
	var acc account.Account
	json.Unmarshal(metadata, &acc)
	return &acc, nil
}

func (r *accountPostgresRepository) Update(ctx context.Context, acc *account.Account) error {
	acc.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(acc)
	_, err := r.db.ExecContext(ctx, "UPDATE auth.accounts SET metadata = $1 WHERE id = $2", metadata, acc.ID)
	return err
}

func (r *accountPostgresRepository) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *accountPostgresRepository) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *accountPostgresRepository) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}


