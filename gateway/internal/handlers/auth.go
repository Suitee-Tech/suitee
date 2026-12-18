package handlers

import (
	"net/http"
	"strings"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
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
	authProxy := pxy.ReverseProxy(cfg.AuthServiceURL)
	userQuota := gwmiddleware.RequirePlanQuota(cfg.FinancialServiceURL, "users", cfg.PlanAccessEnabled)
	companiesGate := func(c *gin.Context) {
		if c.Request.Method == http.MethodPost {
			trimmed := strings.TrimRight(c.Request.URL.Path, "/")
			if strings.HasSuffix(trimmed, "/invite") || strings.HasSuffix(trimmed, "/users") {
				userQuota(c)
				if c.IsAborted() {
					return
				}
			}
		}
		authProxy(c)
	}
	auditAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "audit_trail", cfg.PlanAccessEnabled, false)
	r.Any("/api/v1/auth", authProxy)
	r.Any("/api/v1/auth/*path", authProxy)
	r.Any("/api/v1/companies", authProxy)
	r.Any("/api/v1/companies/*path", companiesGate)
	r.Any("/api/v1/settings", authProxy)
	r.Any("/api/v1/settings/*path", authProxy)
	r.Any("/api/v1/lgpd", authProxy)
	r.Any("/api/v1/lgpd/*path", authProxy)
	r.Any("/api/v1/audit-trail", auditAccess, authProxy)
	r.Any("/api/v1/audit-trail/*path", auditAccess, authProxy)
}
