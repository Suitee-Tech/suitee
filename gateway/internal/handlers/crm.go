package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"
	"strings"

	"github.com/gin-gonic/gin"
)

// RegisterCRM registra as rotas de CRM no gateway.
//
// @Summary     Rotas de CRM
// @Description Encaminha requisições de leads, corretores, clientes e exportações
//
//	para o serviço de CRM (toca-crm).
//	O envio de convite de portal do cliente em /leads/:id/invite requer
//	a feature "client_portal" no plano.
//
// @Tags        crm
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     402 {object} map[string]interface{} "Plano não inclui a feature"
// @Failure     502 {object} map[string]interface{} "Serviço de CRM indisponível"
// @Router      /api/v1/leads [get]
func RegisterCRM(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/leads", pxy.ReverseProxy(cfg.CRMServiceURL))
	leadsProxy := pxy.ReverseProxy(cfg.CRMServiceURL)
	portalInviteAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "client_portal", cfg.PlanAccessEnabled, false)
	r.Any("/api/v1/leads/*path", func(c *gin.Context) {
		if c.Request.Method == "POST" && strings.HasSuffix(c.Param("path"), "/invite") {
			portalInviteAccess(c)
			if c.IsAborted() {
				return
			}
		}
		leadsProxy(c)
	})
	r.Any("/api/v1/brokers", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/brokers/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
}
