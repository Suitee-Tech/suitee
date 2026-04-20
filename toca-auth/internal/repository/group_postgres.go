package repository

import (
	"context"
	"fmt"

	"github.com/oginoino/toca-auth/internal/domain/group"
	"github.com/oginoino/toca/pkg/database"
)

type groupPostgresRepository struct {
	db *database.PostgresDB
}

func NewGroupPostgresRepository(db *database.PostgresDB) group.Repository {
	return &groupPostgresRepository{db: db}
}

func (r *groupPostgresRepository) Create(ctx context.Context, g *group.Group) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) GetByID(ctx context.Context, id string) (*group.Group, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) ListByCompanyID(ctx context.Context, companyID string) ([]*group.Group, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) Update(ctx context.Context, g *group.Group) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) Delete(ctx context.Context, id string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) AddMember(ctx context.Context, groupID string, member group.GroupMember) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) RemoveMember(ctx context.Context, groupID, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) RemoveMemberFromAllGroups(ctx context.Context, companyID, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *groupPostgresRepository) GetByMemberAndCompany(ctx context.Context, memberID, companyID string) ([]*group.Group, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
