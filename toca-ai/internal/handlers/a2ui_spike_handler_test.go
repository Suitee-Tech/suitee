package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestA2UISpikeHandler_GatedByFeatureFlagAndSyntheticOnly(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Setenv("AI_A2UI_SPIKE_ENABLED", "")
	r := gin.New()
	r.GET("/ai/a2ui/spike", A2UISpike)

	wDisabled := httptest.NewRecorder()
	r.ServeHTTP(wDisabled, httptest.NewRequest(http.MethodGet, "/ai/a2ui/spike", nil))
	if wDisabled.Code != http.StatusNotFound {
		t.Fatalf("expected 404 when spike disabled, got %d", wDisabled.Code)
	}

	t.Setenv("AI_A2UI_SPIKE_ENABLED", "true")
	wEnabled := httptest.NewRecorder()
	r.ServeHTTP(wEnabled, httptest.NewRequest(http.MethodGet, "/ai/a2ui/spike?scenario=overview", nil))
	if wEnabled.Code != http.StatusOK {
		t.Fatalf("expected 200 when spike enabled, got %d body=%s", wEnabled.Code, wEnabled.Body.String())
	}

	var parsed struct {
		Data struct {
			Version   string           `json:"version"`
			CatalogID string           `json:"catalogId"`
			Synthetic bool             `json:"synthetic"`
			Envelopes []map[string]any `json:"envelopes"`
		} `json:"data"`
	}
	if err := json.Unmarshal(wEnabled.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("decode spike response: %v", err)
	}
	if parsed.Data.Version != "1.0" || parsed.Data.CatalogID != "suitee.imob.v1" || !parsed.Data.Synthetic || len(parsed.Data.Envelopes) != 3 {
		t.Fatalf("unexpected spike payload: %+v", parsed.Data)
	}
}
