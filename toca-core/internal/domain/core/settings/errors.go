package settings

import (
	"fmt"
	"sort"
	"strings"
)

// InvalidPermissionMatrixError indica que o payload de PUT /permissions trouxe
// ids de permissão ou chaves de papel que não existem no catálogo canônico.
//
// MOTIVAÇÃO (achado A6 da revisão de permissões de 2026-09-19): o serviço
// DESCARTAVA em silêncio os ids desconhecidos e não validava as chaves de papel
// dentro de `Permission.Roles`. O cliente recebia 200 "permissions updated" e
// acreditava ter salvo — enquanto toggles do frontend (que tinha um catálogo
// próprio, divergente) simplesmente não tinham efeito. Erro explícito é a única
// forma de o operador perceber que a tela e o servidor discordam.
type InvalidPermissionMatrixError struct {
	UnknownPermissionIDs []string
	UnknownRoles         []string
}

func (e *InvalidPermissionMatrixError) Error() string {
	parts := make([]string, 0, 2)
	if len(e.UnknownPermissionIDs) > 0 {
		parts = append(parts, fmt.Sprintf("permissões desconhecidas: %s", strings.Join(e.UnknownPermissionIDs, ", ")))
	}
	if len(e.UnknownRoles) > 0 {
		parts = append(parts, fmt.Sprintf("papéis desconhecidos: %s", strings.Join(e.UnknownRoles, ", ")))
	}
	return "matriz de permissões inválida — " + strings.Join(parts, "; ")
}

// NormalizePermissionMatrix valida a matriz contra o catálogo canônico,
// preenchendo os papéis ausentes com `false` e devolvendo erro quando há ids ou
// papéis fora do catálogo.
func NormalizePermissionMatrix(
	perms []Permission,
	catalogIDs map[string]bool,
	validRoles map[string]bool,
	allRoles []string,
) ([]Permission, error) {
	unknownIDs := map[string]bool{}
	unknownRoles := map[string]bool{}

	out := make([]Permission, 0, len(perms))
	for _, p := range perms {
		if !catalogIDs[p.ID] {
			unknownIDs[p.ID] = true
			continue
		}
		roles := make(map[string]bool, len(allRoles))
		for _, role := range allRoles {
			roles[role] = p.Roles[role] // ausente => false
		}
		for role := range p.Roles {
			if !validRoles[role] {
				unknownRoles[role] = true
			}
		}
		p.Roles = roles
		out = append(out, p)
	}

	if len(unknownIDs) > 0 || len(unknownRoles) > 0 {
		return nil, &InvalidPermissionMatrixError{
			UnknownPermissionIDs: sortedKeys(unknownIDs),
			UnknownRoles:         sortedKeys(unknownRoles),
		}
	}
	return out, nil
}

func sortedKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
