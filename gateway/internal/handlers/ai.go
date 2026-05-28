package handlers

import (
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"

	"github.com/gin-gonic/gin"
)

func RegisterAI(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	r.Any("/api/v1/ai/chat", pxy.StreamingReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations", pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/conversations/*path", pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/suggestions", pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/health", pxy.ReverseProxy(cfg.AIServiceURL))
	r.Any("/api/v1/ai/tools", pxy.ReverseProxy(cfg.AIServiceURL))
}
