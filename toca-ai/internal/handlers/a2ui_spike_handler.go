package handlers

import (
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/toca-ai/internal/a2ui"
)

// IsA2UIEnabled reports whether native A2UI v1.0 surface emission is active
// (enabled by default; set AI_A2UI_ENABLED=false to revert exclusively to suitee_cards/Markdown).
func IsA2UIEnabled() bool {
	return a2ui.IsEnabled()
}

func IsA2UISpikeEnabled() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("AI_A2UI_SPIKE_ENABLED")))
	return v == "true" || v == "1" || v == "yes"
}

// A2UISpike serves a controlled synthetic-data A2UI v1.0 payload behind the
// AI_A2UI_SPIKE_ENABLED feature flag (disabled by default). Never touches PII or DB.
func A2UISpike(c *gin.Context) {
	if !IsA2UISpikeEnabled() {
		c.JSON(http.StatusNotFound, gin.H{"error": "a2ui spike disabled"})
		return
	}

	scenario := strings.TrimSpace(c.Query("scenario"))
	envelopes, err := a2ui.BuildSyntheticDemo(scenario)
	if err != nil {
		response.InternalServerError(c, "failed to build synthetic a2ui demo")
		return
	}
	response.Success(c, "ok", gin.H{
		"version":   a2ui.ProtocolVersion,
		"catalogId": a2ui.CatalogID,
		"synthetic": true,
		"envelopes": envelopes,
	})
}
