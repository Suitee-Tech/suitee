package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

func RegisterSignature(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/signature", pxy.ReverseProxy(cfg.SignatureServiceURL))
	r.Any("/api/v1/signature/*path", pxy.ReverseProxy(cfg.SignatureServiceURL))
	r.Any("/webhooks/clicksign", pxy.ReverseProxy(cfg.SignatureServiceURL))
}
