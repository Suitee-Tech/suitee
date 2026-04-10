package auth

const (
	FunctionalRoleAdmin      = "admin"
	FunctionalRoleGestor     = "gestor"
	FunctionalRoleCorretor   = "corretor"
	FunctionalRoleOperacoes  = "operacoes"
	FunctionalRoleFinanceiro = "financeiro"
	FunctionalRoleMarketing  = "marketing"
	FunctionalRoleAuditor    = "auditor"
	FunctionalRoleParceiro   = "parceiro"
	FunctionalRoleCliente    = "cliente"
)

var AllFunctionalRoles = []string{
	FunctionalRoleAdmin,
	FunctionalRoleGestor,
	FunctionalRoleCorretor,
	FunctionalRoleOperacoes,
	FunctionalRoleFinanceiro,
	FunctionalRoleMarketing,
	FunctionalRoleAuditor,
	FunctionalRoleParceiro,
	FunctionalRoleCliente,
}

func IsValidFunctionalRole(r string) bool {
	for _, role := range AllFunctionalRoles {
		if role == r {
			return true
		}
	}
	return false
}
