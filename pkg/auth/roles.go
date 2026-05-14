package auth

import "strings"

const (
	FunctionalRoleAdmin = "admin"
)

// Profile constants. `permission` (sometimes called "profile" in the UI)
// is the user's overarching access tier, orthogonal to functional_role.
// Owner/admin are root-level profiles that grant blanket access to every
// permission in the catalog — historically enforced via a hardcoded
// bypass in the middleware. The bypass now lives in the PermissionProvider
// so the catalog is the single source of authorization decisions; this
// constant exists so callers don't sprinkle string literals through the
// codebase.
const (
	ProfileOwner = "owner"
	ProfileAdmin = "admin"
)

// IsRootProfile returns true when the given profile string grants blanket
// access to the permission catalog. Matched case-insensitively because the
// value enters the system from multiple sources (JWT claims, app_metadata,
// internal API headers) with inconsistent casing.
func IsRootProfile(profile string) bool {
	switch strings.ToLower(strings.TrimSpace(profile)) {
	case ProfileOwner, ProfileAdmin:
		return true
	}
	return false
}

// AllFunctionalRoles is a list of all functional roles available in the system
var AllFunctionalRoles = []string{
	FunctionalRoleAdmin,
	"gestor",
	"corretor",
	"operacoes",
	"financeiro",
	"marketing",
	"auditor",
	"parceiro",
	"cliente",
}

// RoleLabels is a map of functional role IDs to their display labels in Portuguese
var RoleLabels = map[string]string{
	"admin":      "Administrador",
	"gestor":     "Gestor",
	"corretor":   "Corretor",
	"operacoes":  "Operações",
	"financeiro": "Financeiro",
	"marketing":  "Marketing",
	"auditor":    "Auditor",
	"parceiro":   "Parceiro",
	"cliente":    "Cliente",
}

// IsValidFunctionalRole checks if a given role string is a valid functional role
func IsValidFunctionalRole(r string) bool {
	for _, role := range AllFunctionalRoles {
		if role == r {
			return true
		}
	}
	return false
}
