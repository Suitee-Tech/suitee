package routes

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
)

// TestDocumensoProxyRouteRequiresAuthAndGlobalMiddlewareRuns ensures:
// 1. The legacy unauthenticated /internal/documenso/signed-pdf/:envelopeId route is removed (returns 404).
// 2. The protected /api/v1/signature/internal/documenso/signed-pdf/:envelopeId rejects unauthenticated calls (401).
// 3. Global middlewares registered before routes (RequestID) execute on every response.
func TestDocumensoProxyRouteRequiresAuthAndGlobalMiddlewareRuns(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	gin.SetMode(gin.TestMode)

	r := SetupRouter(config.BaseConfig{Port: "8093"}, nil, Deps{})

	// 1. Unauthenticated root proxy route must not exist anymore.
	wLegacy := httptest.NewRecorder()
	r.ServeHTTP(wLegacy, httptest.NewRequest(http.MethodGet, "/internal/documenso/signed-pdf/env-123", nil))
	if wLegacy.Code != http.StatusNotFound {
		t.Fatalf("GET /internal/documenso/signed-pdf/env-123 should be removed (404), got %d", wLegacy.Code)
	}
	if wLegacy.Header().Get("X-Request-Id") == "" {
		t.Fatalf("expected X-Request-Id header from pre-route RequestID middleware")
	}

	// 2. Internal proxy route must reject unauthenticated calls.
	wAuth := httptest.NewRecorder()
	r.ServeHTTP(wAuth, httptest.NewRequest(http.MethodGet, "/api/v1/signature/internal/documenso/signed-pdf/env-123", nil))
	if wAuth.Code != http.StatusUnauthorized {
		t.Fatalf("GET /api/v1/signature/internal/documenso/signed-pdf/env-123 without auth should return 401, got %d", wAuth.Code)
	}
	if wAuth.Header().Get("X-Request-Id") == "" {
		t.Fatalf("expected X-Request-Id header on 401 response")
	}
}
