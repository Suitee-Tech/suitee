package handlers

import (
	"strings"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterSites expõe o toca-sites na borda autenticada (`/api/v1/sites*`).
//
// @Summary     Rotas de sites de imobiliárias
// @Description Encaminha requisições de gerenciamento de sites multi-tenant para o
//
//	serviço de sites (toca-sites). O site público ({marca}.imoveis.suitee.com.br)
//	é roteado pelo Traefik diretamente ao toca-web (Next.js) — essas rotas
//	existem aqui apenas para chamadas diretas do frontend público à API.
//
// @Tags        sites
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de sites indisponível"
// @Router      /api/v1/sites [get]
func RegisterSites(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	sitesProxy := pxy.ReverseProxy(cfg.SitesServiceURL)
	sitesAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "sites", cfg.PlanAccessEnabled, false)
	siteGate := func(c *gin.Context) {
		p := strings.TrimRight(c.Request.URL.Path, "/")
		if strings.HasPrefix(p, "/api/v1/sites/public") || strings.HasPrefix(p, "/api/v1/sites/portal") {
			sitesProxy(c)
			return
		}
		sitesAccess(c)
		if c.IsAborted() {
			return
		}
		sitesProxy(c)
	}
	r.Any("/api/v1/sites", siteGate)
	r.Any("/api/v1/sites/*path", siteGate)
}
