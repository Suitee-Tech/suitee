package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterAuth registra as rotas de autenticação e identidade no gateway.
//
// @Summary     Rotas de autenticação
// @Description Encaminha requisições de autenticação, empresas, configurações,
//
//	LGPD e trilha de auditoria para o serviço de autenticação (toca-auth).
//
// @Tags        auth
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de autenticação indisponível"
// @Router      /api/v1/auth [get]
func RegisterAuth(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/auth", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/auth/*path", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/companies", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/companies/*path", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/settings", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/settings/*path", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/lgpd", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/lgpd/*path", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/audit-trail", pxy.ReverseProxy(cfg.AuthServiceURL))
	r.Any("/api/v1/audit-trail/*path", pxy.ReverseProxy(cfg.AuthServiceURL))
}
