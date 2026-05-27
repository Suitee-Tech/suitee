package handlers

import (
	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

// GatewayStatusHandler expõe GET /financial/gateway-status.
// Não exige tenant context — o status é global ao deployment do
// toca-financial e alimenta o banner "Modo manual ativo" no frontend.
type GatewayStatusHandler struct {
	service *service.GatewayStatusService
}

func NewGatewayStatusHandler(s *service.GatewayStatusService) *GatewayStatusHandler {
	return &GatewayStatusHandler{service: s}
}

// Get godoc
// @Summary      Get payment gateway status
// @Description  Retorna se o gateway de pagamento está ativo (GATEWAY) ou se o sistema está operando em modo manual (MANUAL). Alimenta o banner do frontend.
// @Tags         financial
// @Produce      json
// @Security     BearerAuth
// @Success      200 {object} response.Response{data=service.GatewayStatusDTO}
// @Router       /financial/gateway-status [get]
func (h *GatewayStatusHandler) Get(c *gin.Context) {
	response.Success(c, "Gateway status retrieved successfully", h.service.Get())
}
