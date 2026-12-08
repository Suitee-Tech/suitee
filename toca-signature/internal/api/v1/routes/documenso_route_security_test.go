package routes

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/toca-signature/internal/documenso"
	"github.com/oginoino/toca/toca-signature/internal/domain/envelope"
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

	// 3. Bearer JWT alone (without X-Internal-Key) must be rejected (401).
	wBearer := httptest.NewRecorder()
	reqBearer := httptest.NewRequest(http.MethodGet, "/api/v1/signature/internal/documenso/signed-pdf/env-123", nil)
	reqBearer.Header.Set("Authorization", "Bearer user.jwt.token")
	r.ServeHTTP(wBearer, reqBearer)
	if wBearer.Code != http.StatusUnauthorized {
		t.Fatalf("GET /api/v1/signature/internal/documenso/signed-pdf/env-123 with only Bearer token should return 401, got %d", wBearer.Code)
	}
}

type routeSecurityRepo struct {
	envelope.Repository
	byExternal map[string]*envelope.SignatureEnvelope
}

func (r *routeSecurityRepo) GetByExternalID(_ context.Context, extID string) (*envelope.SignatureEnvelope, error) {
	return r.byExternal[extID], nil
}

func TestDocumensoProxyRoute_EnforcesTenantOwnershipAndRequiresTenant(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	gin.SetMode(gin.TestMode)

	repo := &routeSecurityRepo{
		byExternal: map[string]*envelope.SignatureEnvelope{
			"env-victim": {
				ID:                 "id-victim",
				TenantID:           "tenant-victim",
				ContractID:         "contract-victim",
				ExternalEnvelopeID: "env-victim",
			},
		},
	}
	r := SetupRouter(config.BaseConfig{Port: "8093"}, nil, Deps{
		Repo:              repo,
		DocumensoDBReader: documenso.NewDBReader("postgres://unused"),
	})

	t.Run("missing X-Tenant-Id returns 400", func(t *testing.T) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/v1/signature/internal/documenso/signed-pdf/env-victim", nil)
		req.Header.Set("X-Internal-Key", "test-internal-key")
		r.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("expected 400 when tenant header missing, got %d: %s", w.Code, w.Body.String())
		}
	})

	t.Run("foreign X-Tenant-Id returns 403 Forbidden", func(t *testing.T) {
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/v1/signature/internal/documenso/signed-pdf/env-victim", nil)
		req.Header.Set("X-Internal-Key", "test-internal-key")
		req.Header.Set("X-Tenant-Id", "tenant-attacker")
		r.ServeHTTP(w, req)
		if w.Code != http.StatusForbidden {
			t.Fatalf("expected 403 Forbidden on cross-tenant envelope read, got %d: %s", w.Code, w.Body.String())
		}
	})
}
