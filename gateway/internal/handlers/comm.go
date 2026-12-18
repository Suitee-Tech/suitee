package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	gwmiddleware "github.com/oginoino/toca/gateway/internal/middleware"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterComm registra as rotas de comunicação no gateway.
//
// @Summary     Rotas de comunicação
// @Description Encaminha requisições de mensagens, canais, templates, métricas,
//
//	notificações, WebSocket, uploads, sessão WhatsApp (OpenWA) e
//	webhooks inbound do OpenWA para o serviço de comunicação (toca-comm).
//	O webhook do OpenWA é autenticado por HMAC-SHA256 (X-OpenWA-Signature).
//
// @Tags        comm
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de comunicação indisponível"
// @Router      /api/v1/messages [get]
func RegisterComm(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/messages", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/messages/*path", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/channels", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/channels/*path", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/templates", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/templates/*path", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/metrics", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/metrics/*path", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/notifications", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/notifications/*path", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/ws", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/uploads/*path", pxy.ReverseProxy(cfg.CommServiceURL))

	// ── OpenWA / WhatsApp ────────────────────────────────────────────────────
	// Sessão WhatsApp por tenant (requer JWT — validado pelo toca-comm — e
	// feature "whatsapp" disponível no plano Pro).
	whatsappAccess := gwmiddleware.RequirePlanFeature(cfg.FinancialServiceURL, "whatsapp", cfg.PlanAccessEnabled, false)
	r.Any("/api/v1/comm/whatsapp/session", whatsappAccess, pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/comm/whatsapp/session/*path", whatsappAccess, pxy.ReverseProxy(cfg.CommServiceURL))

	// Webhook inbound do OpenWA — sem JWT, autenticado por HMAC-SHA256
	// (X-OpenWA-Signature). O container openwa chama esta URL diretamente.
	r.Any("/api/v1/webhooks/openwa", pxy.ReverseProxy(cfg.CommServiceURL))
	r.Any("/api/v1/webhooks/openwa/*path", pxy.ReverseProxy(cfg.CommServiceURL))
}
