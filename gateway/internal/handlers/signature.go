package handlers

import (
	"net/url"

	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterSignature registra as rotas de assinatura eletrônica no gateway.
//
// @Summary     Rotas de assinatura eletrônica
// @Description Encaminha requisições de assinatura eletrônica para o serviço de
//
//	assinatura (toca-signature). Requer a feature "electronic_signature"
//	no plano. O webhook do ClickSign e a verificação pública (/public/signature/verify)
//	não exigem autenticação prévia.
//
// @Tags        signature
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     402 {object} map[string]interface{} "Plano não inclui assinatura eletrônica"
// @Failure     502 {object} map[string]interface{} "Serviço de assinatura indisponível"
// @Router      /api/v1/signature [get]
func RegisterSignature(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	signatureProxy := pxy.ReverseProxy(cfg.SignatureServiceURL)
	r.GET("/api/v1/public/signature/verify/:contractId", func(c *gin.Context) {
		c.Request.URL.Path = "/public/signature/verify/" + url.PathEscape(c.Param("contractId"))
		c.Request.URL.RawPath = ""
		signatureProxy(c)
	})

	access := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "electronic_signature", cfg.PlanAccessEnabled, true)
	r.Any("/api/v1/signature", access, signatureProxy)
	r.Any("/api/v1/signature/*path", access, signatureProxy)
	r.Any("/webhooks/clicksign", signatureProxy)
	r.POST("/webhooks/documenso", signatureProxy)
}
