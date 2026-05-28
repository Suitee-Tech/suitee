package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

func RegisterCRM(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/leads", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/leads/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/brokers", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/brokers/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/customers/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports", pxy.ReverseProxy(cfg.CRMServiceURL))
	r.Any("/api/v1/exports/*path", pxy.ReverseProxy(cfg.CRMServiceURL))
}
