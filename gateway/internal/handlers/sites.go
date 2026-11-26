package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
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
	r.Any("/api/v1/sites", pxy.ReverseProxy(cfg.SitesServiceURL))
	r.Any("/api/v1/sites/*path", pxy.ReverseProxy(cfg.SitesServiceURL))
}
