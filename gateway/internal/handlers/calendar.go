package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

func RegisterCalendar(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/appointments", pxy.ReverseProxy(cfg.CalendarServiceURL))
	r.Any("/api/v1/appointments/*path", pxy.ReverseProxy(cfg.CalendarServiceURL))
}
