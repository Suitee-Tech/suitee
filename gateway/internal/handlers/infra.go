package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/metrics"
)

// RegisterInfra monta os endpoints de infraestrutura da engine PÚBLICA.
//
// @Summary     Health check público
// @Description Retorna o status de saúde básico do gateway (liveness).
//
//	SECURITY (achado B1/2026-09-19): /metrics NÃO é registrado aqui —
//	o scrape ocorre no listener interno (GATEWAY_METRICS_PORT) que não
//	é publicado pela borda.
//
// @Tags        infra
// @Produce     json
// @Success     200 {object} map[string]interface{} "gateway ok"
// @Router      /health [get]
func RegisterInfra(r *gin.Engine) {
	r.Any("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "ok",
			"service": "gateway",
		})
	})
}

// RegisterMetrics monta o endpoint de scrape na engine interna de métricas.
//
// @Summary     Métricas Prometheus (interno)
// @Description Expõe métricas no formato Prometheus para scrape interno.
//
//	Disponível apenas no listener interno (GATEWAY_METRICS_PORT) —
//	não é publicado pela borda pública.
//
// @Tags        infra
// @Produce     plain
// @Success     200 "Métricas no formato Prometheus"
// @Router      /metrics [get]
func RegisterMetrics(r *gin.Engine) {
	r.GET("/metrics", metrics.Handler())
}
