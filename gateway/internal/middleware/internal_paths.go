package middleware

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/logger"
)

// internalPathMarker é o segmento que identifica uma rota service-to-service.
// O contrato dos serviços é `/api/v1/<serviço>/internal/...` (toca-deal,
// toca-signature, toca-crm, toca-financeiro, toca-ops, toca-calendar,
// toca-comm, toca-ai). Essas rotas autenticam por `X-Internal-Key` — um
// segredo estático compartilhado, sem vínculo de tenant — e recebem o tenant
// do chamador (`?tenant_id=` ou `X-Tenant-Id`).
const internalPathMarker = "/internal/"

// RejectInternalPaths impede que a borda pública sirva rotas internas.
//
// P0/C10 (revisão de permissões de 2026-09-19): o gateway proxia
// `/api/v1/deal/internal/*path` e `/api/v1/signature/*path` — este último
// casava `/api/v1/signature/internal/...`. Como o proxy repassa os headers do
// cliente sem filtrar, qualquer pessoa com a `INTERNAL_API_KEY` lia deals,
// contratos e os bytes de documentos de qualquer tenant informando o tenant
// desejado, pela internet.
//
// O tráfego interno legítimo NÃO passa por aqui: os serviços conversam entre si
// pela rede do compose, usando `*_SERVICE_URL` direto no serviço
// (ex.: `DEAL_SERVICE_URL=http://toca-deal:8085`). A denylist é global e
// declarativa de propósito: cobre rotas internas futuras sem depender de
// alguém lembrar de não registrá-las.
//
// Respondemos 404 (não 403) para não confirmar a existência dessas rotas.
//
// O bloqueio é por segmento: qualquer caminho que tenha `internal` como
// segmento de URL é recusado, inclusive `/api/v1/internal` (que não é rota
// pública de nenhum serviço). Ser conservador aqui não custa funcionalidade e
// evita depender de o chamador acertar a forma exata do caminho.
// retiredPathPrefixes lista caminhos públicos que foram RETIRADOS do produto.
// A borda responde 404 mesmo que alguém volte a registrá-los (proxy no gateway
// ou rota no serviço): sem isso, um `r.Any("/api/v1/x/*path", proxy)` esquecido
// reabre a superfície sem ninguém perceber.
//
// P1/A20 — `/api/v1/portal`: era a superfície por token do portal do cliente
// (token = base64("tenantID:dealID"), sem HMAC e sem TTL; o tenant vinha do
// token e o escopo de corretor era desligado). A capacidade vive na superfície
// autenticada `/api/v1/client-portal/*`.
var retiredPathPrefixes = []string{
	"/api/v1/portal/",
}

// RejectInternalPaths impede que a borda pública sirva rotas internas e
// caminhos retirados.
func RejectInternalPaths() gin.HandlerFunc {
	return func(c *gin.Context) {
		path := c.Request.URL.EscapedPath()
		if path == "" {
			path = c.Request.URL.Path
		}
		// Case-insensitive e tolerante a barras duplicadas: `//internal//` não
		// pode virar um bypass.
		normalized := strings.ToLower(strings.Join(strings.FieldsFunc(path, func(r rune) bool { return r == '/' }), "/"))
		normalizedPath := "/" + normalized
		for _, retired := range retiredPathPrefixes {
			if normalizedPath == strings.TrimSuffix(retired, "/") || strings.HasPrefix(normalizedPath, retired) {
				logger.Warn("edge.blocked_retired_path",
					"event", "edge.blocked_retired_path",
					"ip", c.ClientIP(),
					"path", path,
					"method", c.Request.Method,
				)
				c.AbortWithStatusJSON(http.StatusNotFound, gin.H{
					"success":    false,
					"message":    "not found",
					"statusCode": http.StatusNotFound,
					"data":       nil,
				})
				return
			}
		}
		if strings.Contains("/"+normalized+"/", internalPathMarker) {
			// slog (pkg/logger) espera pares chave/valor.
			logger.Warn("edge.blocked_internal_path",
				"event", "edge.blocked_internal_path",
				"ip", c.ClientIP(),
				"path", path,
				"method", c.Request.Method,
				"user_agent", c.Request.UserAgent(),
			)
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{
				"success":    false,
				"message":    "not found",
				"statusCode": http.StatusNotFound,
				"data":       nil,
			})
			return
		}
		c.Next()
	}
}
