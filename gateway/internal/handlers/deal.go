package handlers

import (
	"strings"

	"github.com/gin-gonic/gin"
	gwconfig "github.com/oginoino/toca/gateway/internal/config"
	"github.com/oginoino/toca/gateway/internal/services/proxy"
)

func RegisterDeal(r *gin.Engine, cfg gwconfig.Config, pxy *proxy.Service) {
	contractsRouter := func(c *gin.Context) {
		path := c.Param("path")
		if strings.HasSuffix(path, "/security-deposit-balance") {
			pxy.ReverseProxy(cfg.FinancialServiceURL)(c)
			return
		}
		pxy.ReverseProxy(cfg.DealServiceURL)(c)
	}

	r.Any("/api/v1/deals", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/deals/*path", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contracts", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contracts/*path", contractsRouter)
	// P0/C10: as rotas /api/v1/deal/internal são service-to-service e NÃO são
	// publicadas na borda. Antes, estes dois registros — somados ao repasse de
	// headers sem filtro — permitiam ler deals, contratos e bytes de documentos
	// de qualquer tenant com a INTERNAL_API_KEY, pela internet. O tráfego
	// interno legítimo usa DEAL_SERVICE_URL direto no serviço. Vale também a
	// denylist global em middleware.RejectInternalPaths.
	r.Any("/api/v1/contract-templates", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/contract-templates/*path", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/checklist-templates", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/checklist-templates/*path", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/documents", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/documents/*path", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/portal", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/portal/*path", pxy.ReverseProxy(cfg.DealServiceURL))

	clientPortalRouter := func(c *gin.Context) {
		path := c.Param("path")
		switch {
		case strings.HasPrefix(path, "/rentals"),
			strings.HasPrefix(path, "/transfers"),
			strings.HasPrefix(path, "/charges"),
			strings.HasPrefix(path, "/informes"),
			strings.HasPrefix(path, "/owner-statements"):
			pxy.ReverseProxy(cfg.FinancialServiceURL)(c)
			return
		case strings.HasPrefix(path, "/overview"):
			// Portal overview (lead + imóveis recomendados) fica no toca-crm.
			pxy.ReverseProxy(cfg.CRMServiceURL)(c)
			return
		case strings.HasPrefix(path, "/leads/") && (strings.HasSuffix(path, "/visit-request") || strings.HasSuffix(path, "/visit") || strings.HasSuffix(path, "/channel")):
			// Solicitação/edição/cancelamento de visita + canal de chat (lead-scoped) fica no toca-crm.
			pxy.ReverseProxy(cfg.CRMServiceURL)(c)
			return
		}
		pxy.ReverseProxy(cfg.DealServiceURL)(c)
	}
	r.Any("/api/v1/client-portal", pxy.ReverseProxy(cfg.DealServiceURL))
	r.Any("/api/v1/client-portal/*path", clientPortalRouter)
}
