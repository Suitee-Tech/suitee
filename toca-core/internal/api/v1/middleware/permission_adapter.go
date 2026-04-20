package middleware

import (
	"context"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
)

type CorePermissionProvider interface {
	GetPermissions(ctx context.Context, tenantID string) (*settings.RolePermissions, error)
}

type PermissionAdapter struct {
	provider CorePermissionProvider
}

func NewPermissionAdapter(provider CorePermissionProvider) *PermissionAdapter {
	return &PermissionAdapter{provider: provider}
}

func (a *PermissionAdapter) GetRolesMap(ctx context.Context, tenantID, requiredPermission string) (map[string]bool, error) {
	rolePerms, err := a.provider.GetPermissions(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if rolePerms != nil {
		for _, p := range rolePerms.Permissions {
			if p.ID == requiredPermission {
				return p.Roles, nil
			}
		}
	}

	// Fallback to default matrix if not found
	defaults := settings.BuildDefaultMatrix()
	for _, p := range defaults {
		if p.ID == requiredPermission {
			return p.Roles, nil
		}
	}

	return map[string]bool{}, nil
}
