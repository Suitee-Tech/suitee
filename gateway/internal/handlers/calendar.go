package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

// RegisterCalendar registra as rotas de calendário e agendamentos no gateway.
//
// @Summary     Rotas de calendário
// @Description Encaminha requisições de agendamentos e exportação de calendário (.ics)
//
//	para o serviço de calendário (toca-calendar).
//	O download público do .ics é autorizado pelo token da própria URL.
//
// @Tags        calendar
// @Produce     json
// @Success     200 {object} map[string]interface{}
// @Failure     401 {object} map[string]interface{} "Não autenticado"
// @Failure     502 {object} map[string]interface{} "Serviço de calendário indisponível"
// @Router      /api/v1/appointments [get]
func RegisterCalendar(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/appointments", pxy.ReverseProxy(cfg.CalendarServiceURL))
	r.Any("/api/v1/appointments/*path", pxy.ReverseProxy(cfg.CalendarServiceURL))
	// Download assinado do .ics enviado por e-mail: a autorização é o token da
	// própria URL, então a borda só encaminha (o serviço valida tenant e prazo).
	r.GET("/api/v1/calendar/public/appointments/:id/calendar.ics", pxy.ReverseProxy(cfg.CalendarServiceURL))
}
