package auth

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/clients"
	appCtx "github.com/oginoino/toca/pkg/context"
)

type CorePermissionProvider struct {
	coreClient *clients.CoreClient
}

func NewCorePermissionProvider(coreClient *clients.CoreClient) *CorePermissionProvider {
	return &CorePermissionProvider{coreClient: coreClient}
}

func (p *CorePermissionProvider) GetRolesMap(ctx context.Context, tenantID, requiredPermission string) (map[string]bool, error) {
	if p.coreClient == nil {
		return nil, fmt.Errorf("core client not configured")
	}

	perms, err := p.coreClient.GetMyPermissions(ctx)
	if err != nil {
		return nil, err
	}

	functionalRole, _ := appCtx.GetFunctionalRole(ctx)
	allowed := false
	for _, id := range perms.Permissions {
		if id == requiredPermission {
			allowed = true
			break
		}
	}

	if !allowed {
		return map[string]bool{}, nil
	}

	return map[string]bool{functionalRole: true}, nil
}

