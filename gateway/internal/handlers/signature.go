package handlers

import (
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
//	no plano. O webhook do ClickSign é público (autenticado pelo serviço).
//
// @Tags        signature
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     402 {object} map[string]interface{} "Plano não inclui assinatura eletrônica"
// @Failure     502 {object} map[string]interface{} "Serviço de assinatura indisponível"
// @Router      /api/v1/signature [get]
func RegisterSignature(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	access := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "electronic_signature", cfg.PlanAccessEnabled, true)
	r.Any("/api/v1/signature", access, pxy.ReverseProxy(cfg.SignatureServiceURL))
	r.Any("/api/v1/signature/*path", access, pxy.ReverseProxy(cfg.SignatureServiceURL))
	r.Any("/webhooks/clicksign", pxy.ReverseProxy(cfg.SignatureServiceURL))
}
