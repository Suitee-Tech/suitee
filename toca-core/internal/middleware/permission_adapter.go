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

	// A regra "linha do tenant vence; senão o default do catálogo" vive em
	// settings.EffectiveRoleMap e é a MESMA usada por /me/permissions (achado A5:
	// duas implementações divergiam e a tela mostrava permissão que o middleware
	// negava).
	var stored []settings.Permission
	if rolePerms != nil {
		stored = rolePerms.Permissions
	}
	return settings.EffectiveRoleMap(stored, settings.BuildDefaultMatrix(), requiredPermission), nil
}
