package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterPortal registra as rotas do portal de imóveis no gateway.
//
// @Summary     Rotas do portal
// @Description Encaminha requisições de portais, integrações com portais externos
//
//	e estatísticas de portal para o serviço de portal (toca-portal).
//
// @Tags        portal
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de portal indisponível"
// @Router      /api/v1/portals [get]
func RegisterPortal(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/portals", pxy.ReverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portals/*path", pxy.ReverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/integrations", pxy.ReverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/integrations/*path", pxy.ReverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portal-stats", pxy.ReverseProxy(cfg.PortalServiceURL))
	r.Any("/api/v1/portal-stats/*path", pxy.ReverseProxy(cfg.PortalServiceURL))
}
