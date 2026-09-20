package auth

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/response"
)

// P2/M4 — negação de autorização com trilha.
//
// A revisão de permissões (docs/reviews/2026-09-19-permissoes-acesso-review.md,
// achado M4) mostrou que falhas de autorização saíam como 500/400 em alguns
// handlers e, mesmo quando saíam como 403, não deixavam trilha: não havia como
// responder "quem tentou o quê e foi barrado".
//
// denyAuthz é o ponto único: registra a negação (log + audit.events) e responde
// 403. O Entry é pequeno de propósito — uma negação repetida não pode inflar a
// tabela de auditoria (retenção de 5 anos); a rota, o método e a permissão
// exigida são o que interessa para forense.
func denyAuthz(c *gin.Context, reason, requiredPermission string) {
	tenantID := c.GetString("tenant_id")
	actorID := c.GetString("user_id")
	role := c.GetString("functional_role")
	path := ""
	method := ""
	if c.Request != nil {
		path = c.Request.URL.Path
		method = c.Request.Method
	}

	logger.Warn("authz.denied",
		"event", "authz.denied",
		"reason", reason,
		"permission", requiredPermission,
		"tenant_id", tenantID,
		"actor_id", actorID,
		"functional_role", role,
		"path", path,
		"method", method,
		"ip", c.ClientIP(),
	)

	audit.Record(c.Request.Context(), audit.Entry{
		Action:     "authz.denied",
		EntityType: "http_route",
		EntityID:   method + " " + path,
		Metadata: map[string]any{
			"reason":          reason,
			"required":        requiredPermission,
			"functional_role": role,
			"actor_id":        actorID,
		},
	})

	response.Forbidden(c, "permission denied: insufficient permissions")
}

// DenyGinRequest é a versão pública de denyAuthz para handlers que detectam a
// negação fora de um middleware de permissão (ex.: o serviço devolveu
// "unauthorized"). Registra a trilha e responde 403.
func DenyGinRequest(c *gin.Context, reason, requiredPermission string) {
	denyAuthz(c, reason, requiredPermission)
}
