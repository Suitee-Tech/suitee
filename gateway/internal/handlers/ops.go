package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterOps registra as rotas operacionais no gateway.
//
// @Summary     Rotas de operações
// @Description Encaminha requisições de fornecedores, manutenção, chamados (tickets),
//
//	chaves e vistorias para o serviço de operações (toca-ops).
//
// @Tags        ops
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de operações indisponível"
// @Router      /api/v1/suppliers [get]
func RegisterOps(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/suppliers", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/suppliers/*path", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/maintenance", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/maintenance/*path", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/tickets", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/tickets/*path", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/keys", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/keys/*path", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/inspections", pxy.ReverseProxy(cfg.OpsServiceURL))
	r.Any("/api/v1/inspections/*path", pxy.ReverseProxy(cfg.OpsServiceURL))
}
