package handlers

import (
	"github.com/gin-gonic/gin"
	pkgcontext "github.com/oginoino/toca/pkg/context"
)

// P1/A25 — escopo por corretor nos sub-recursos do negócio.
//
// A revisão de permissões (docs/reviews/2026-09-19-permissoes-acesso-review.md,
// achado A25) mostrou que alguns handlers de sub-recurso (reconcile-signers,
// contratos do negócio, contrato por id e documentos do contrato) só filtravam
// por tenant: dentro do tenant, um `corretor` alcançava negócio de outro corretor.
//
// A regra de escopo é a mesma dos 30+ endpoints vizinhos (scopedBrokerID):
// perfil admin/owner/manager não tem recorte; qualquer outro papel é recortado
// pelo próprio account id. Aqui ela fica numa definição só, para que os handlers
// de contrato/documento não reimplementem a decisão.
func callerBrokerScope(c *gin.Context) string {
	profile, _ := pkgcontext.GetUserPermission(c.Request.Context())
	if privilegedRoles[profile] {
		return ""
	}
	accountID, err := pkgcontext.GetAccountID(c.Request.Context())
	if err != nil {
		return ""
	}
	return accountID
}
