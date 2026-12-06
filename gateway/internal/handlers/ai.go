package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterAI registra as rotas de Inteligência Artificial no gateway.
//
// @Summary     Rotas de IA
// @Description Encaminha requisições para o serviço de IA (chat, conversas, sugestões e ferramentas MCP).
//
//	Requer feature "intelligence" no plano para a maioria das rotas;
//	a rota de ferramentas MCP requer a feature "mcp".
//
// @Tags        ai
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     402 {object} map[string]interface{} "Plano não inclui a feature"
// @Failure     502 {object} map[string]interface{} "Serviço de IA indisponível"
// @Router      /api/v1/ai/chat [get]
func RegisterAI(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	access := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "intelligence", cfg.PlanAccessEnabled, false)
	mcpAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "mcp", cfg.PlanAccessEnabled, false)
	r.Any("/api/v1/ai/chat", access, pxy.StreamingReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations", access, pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations/*path", access, pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/suggestions", access, pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/a2ui/spike", access, pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/health", pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/tools", mcpAccess, pxy.ReverseProxy(cfg.AIServiceURL))
}
