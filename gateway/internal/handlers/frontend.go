package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterFrontend registra as rotas do frontend no gateway.
//
// @Summary     Rotas do frontend
// @Description Encaminha requisições do portal web e assets estáticos para o
//
//	serviço de frontend (toca-web / Next.js).
//
// @Tags        frontend
// @Produce     html
// @Success     200 "HTML do frontend"
// @Failure     502 {object} map[string]interface{} "Serviço de frontend indisponível"
// @Router      /portal [get]
func RegisterFrontend(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/portal", pxy.ReverseProxy(cfg.FrontendURL))
	r.Any("/portal/*path", pxy.ReverseProxy(cfg.FrontendURL))
	r.Any("/assets/*path", pxy.ReverseProxy(cfg.FrontendURL))
}
