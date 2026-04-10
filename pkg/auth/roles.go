package auth

const (
	FunctionalRoleAdmin = "admin"
)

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
