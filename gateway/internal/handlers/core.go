package handlers

import (
	"net/http"
	"strings"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterCore registra as rotas do núcleo do sistema no gateway.
//
// @Summary     Rotas do core
// @Description Encaminha requisições de imóveis, captação, parcerias, configurações
//
//	da empresa, permissões do usuário e health check para o serviço
//	principal (toca-core). A rota /partnerships/shared/leads é uma exceção
//	e é despachada ao toca-crm.
//
// @Tags        core
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço core indisponível"
// @Router      /api/v1/properties [get]
func RegisterCore(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	coreProxy := pxy.ReverseProxy(cfg.CoreServiceURL)
	propertyQuota := gwmiddleware.RequirePlanQuota(cfg.FinancialServiceURL, "properties", cfg.PlanAccessEnabled)
	propertyCreateGate := func(c *gin.Context) {
		if c.Request.Method == http.MethodPost {
			trimmed := strings.TrimRight(c.Request.URL.Path, "/")
			if trimmed == "/api/v1/properties" || trimmed == "/api/v1/properties/capturar" || trimmed == "/api/v1/captacao" {
				propertyQuota(c)
				if c.IsAborted() {
					return
				}
			}
		}
		coreProxy(c)
	}
	r.Any("/api/v1/properties", propertyCreateGate)
	r.Any("/api/v1/properties/*path", propertyCreateGate)
	r.Any("/api/v1/captacao", propertyCreateGate)
	r.Any("/api/v1/captacao/*path", propertyCreateGate)
	partnershipsAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "partnerships", cfg.PlanAccessEnabled, false)
	r.Any("/api/v1/partnerships", partnershipsAccess, coreProxy)
	// The /partnerships subtree (lifecycle + shared/properties) is owned by
	// toca-core, EXCEPT the aggregated shared-leads endpoint
	// (/partnerships/shared/leads), which is owned by toca-crm. gin won't let
	// a static route coexist with this catch-all wildcard, so dispatch by path
	// here rather than registering a second, conflicting route.
	corePartnerships := pxy.ReverseProxy(cfg.CoreServiceURL)
	crmSharedLeads := pxy.ReverseProxy(cfg.CRMServiceURL)
	r.Any("/api/v1/partnerships/*path", partnershipsAccess, func(c *gin.Context) {
		if c.Param("path") == "/shared/leads" {
			crmSharedLeads(c)
			return
		}
		corePartnerships(c)
	})
	r.Any("/api/v1/company-settings", pxy.ReverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/company-settings/*path", pxy.ReverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/me/permissions", pxy.ReverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/me/permissions/*path", pxy.ReverseProxy(cfg.CoreServiceURL))
	r.Any("/api/v1/health", pxy.ReverseProxy(cfg.CoreServiceURL))
}
