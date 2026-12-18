package handlers_test

// Testes do OpenWASessionHandler (GetSession, CreateSession, DeleteSession, GetSessionEvents).
// O OpenWAService é criado com client=nil → IsConfigured() = false → todas as
// rotas respondem 503 "not configured" — o caminho mais seguro de testar sem
// stub de HTTP externo.

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/clients"
	pkgconfig "github.com/oginoino/toca/pkg/config"
	"github.com/oginoino/toca/toca-comm/internal/api/v1/handlers"
	"github.com/oginoino/toca/toca-comm/internal/api/v1/routes"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

// commRouterWithSession monta o router completo com um OpenWASessionHandler
// real, mas com OpenWAService com client nil (não configurado → 503).
func commRouterWithSession(t *testing.T, jwksURL string) *gin.Engine {
	t.Helper()
	gin.SetMode(gin.TestMode)

	cfg := pkgconfig.BaseConfig{}
	cfg.JWT.SupabaseJWKSURL = jwksURL

	inAppSvc := service.NewInAppNotificationService(&inAppMemRepo{}, nil)
	msgSvc := service.NewMessageService(&minimalMessageRepo{}, nil, nil, inAppSvc)
	emailPrefsSvc := service.NewEmailPrefsService(nil)

	// OpenWAService com client=nil → IsConfigured() = false
	openWASvc := service.NewOpenWAService(service.OpenWAServiceConfig{})
	sessionHandler := handlers.NewOpenWASessionHandler(openWASvc)

	return routes.SetupRouter(
		cfg,
		handlers.NewMessageHandler(msgSvc),
		handlers.NewNotificationHandler(service.NewNotificationService(nil)),
		handlers.NewInAppNotificationHandler(inAppSvc),
		handlers.NewEmailPrefsHandler(emailPrefsSvc),
		handlers.NewWebSocketHandler(nil, nil),
		nil,            // openWAWebhookHandler
		sessionHandler, // openWASessionHandler com serviço não-configurado
		nil,
	)
}

// TestOpenWASession_NotConfigured_GetSession — GET /comm/whatsapp/session retorna 503.
func TestOpenWASession_NotConfigured_GetSession(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	r := commRouterWithSession(t, jwks.server.URL)
	token := jwks.tokenWithRole(t, "acc-tenant", "tenant-wa", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/comm/whatsapp/session", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET session não-configurada: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestOpenWASession_NotConfigured_CreateSession — POST /comm/whatsapp/session retorna 503.
func TestOpenWASession_NotConfigured_CreateSession(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	r := commRouterWithSession(t, jwks.server.URL)
	token := jwks.tokenWithRole(t, "acc-tenant", "tenant-wa", "corretor")

	w := doCommRequest(t, r, http.MethodPost,
		"/api/v1/comm/whatsapp/session", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("POST session não-configurada: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestOpenWASession_NotConfigured_DeleteSession — DELETE /comm/whatsapp/session retorna 503.
func TestOpenWASession_NotConfigured_DeleteSession(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	r := commRouterWithSession(t, jwks.server.URL)
	token := jwks.tokenWithRole(t, "acc-tenant", "tenant-wa", "corretor")

	w := doCommRequest(t, r, http.MethodDelete,
		"/api/v1/comm/whatsapp/session", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("DELETE session não-configurada: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestOpenWASession_NotConfigured_GetSessionEvents — GET /comm/whatsapp/session/events retorna 503.
func TestOpenWASession_NotConfigured_GetSessionEvents(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	r := commRouterWithSession(t, jwks.server.URL)
	token := jwks.tokenWithRole(t, "acc-tenant", "tenant-wa", "corretor")

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/comm/whatsapp/session/events", "",
		map[string]string{"Authorization": "Bearer " + token})

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET session events não-configurada: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
}

// TestOpenWASession_Unauthenticated — sem JWT, middleware bloqueia antes do handler.
func TestOpenWASession_Unauthenticated(t *testing.T) {
	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	r := commRouterWithSession(t, jwks.server.URL)

	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/comm/whatsapp/session", "", nil)

	if w.Code != http.StatusUnauthorized && w.Code != http.StatusForbidden {
		t.Fatalf("GET session sem auth: esperado 401/403, veio %d: %s", w.Code, w.Body.String())
	}
}

func doOpenWASessionRequestWithUpstreamStub(t *testing.T, upstreamStatus int, upstreamBody string) *httptest.ResponseRecorder {
	t.Helper()
	core := &chatPermissionsServer{}
	coreSrv := core.start(t)
	defer coreSrv.Close()
	t.Setenv("CORE_SERVICE_URL", coreSrv.URL)
	t.Setenv("REDIS_URI", "")
	core.set("settings:manage_integrations")

	jwks := newCommTestJWKS(t)
	defer jwks.server.Close()

	var hitOpenWA atomic.Bool
	openwaStub := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hitOpenWA.Store(true)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(upstreamStatus)
		_, _ = w.Write([]byte(upstreamBody))
	}))
	defer openwaStub.Close()

	client, err := clients.NewOpenWAClient(clients.OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: openwaStub.URL,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}

	gin.SetMode(gin.TestMode)
	cfg := pkgconfig.BaseConfig{}
	cfg.JWT.SupabaseJWKSURL = jwks.server.URL

	inAppSvc := service.NewInAppNotificationService(&inAppMemRepo{}, nil)
	msgSvc := service.NewMessageService(&minimalMessageRepo{}, nil, nil, inAppSvc)
	openWASvc := service.NewOpenWAService(service.OpenWAServiceConfig{Client: client})
	r := routes.SetupRouter(
		cfg,
		handlers.NewMessageHandler(msgSvc),
		handlers.NewNotificationHandler(service.NewNotificationService(nil)),
		handlers.NewInAppNotificationHandler(inAppSvc),
		handlers.NewEmailPrefsHandler(service.NewEmailPrefsService(nil)),
		handlers.NewWebSocketHandler(nil, nil),
		nil,
		handlers.NewOpenWASessionHandler(openWASvc),
		nil,
	)

	token := jwks.tokenWithRole(t, "acc-tenant", "tenant-wa", "corretor")
	w := doCommRequest(t, r, http.MethodGet,
		"/api/v1/comm/whatsapp/session", "",
		map[string]string{"Authorization": "Bearer " + token})

	if !hitOpenWA.Load() {
		t.Fatalf("esperado que o handler tenha consultado o OpenWA")
	}
	return w
}

// TestOpenWASession_UpstreamUnauthorized_Returns503 — quando o OpenWA responde
// 401 (API key inválida/desatualizada), o handler retorna 503 NOT_CONFIGURED em
// vez de 500 Internal Server Error.
func TestOpenWASession_UpstreamUnauthorized_Returns503(t *testing.T) {
	w := doOpenWASessionRequestWithUpstreamStub(
		t,
		http.StatusUnauthorized,
		`{"message":"Invalid API key","error":"Unauthorized","statusCode":401}`,
	)
	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET session com OpenWA 401: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
	if !containsRaw(w.Body.String(), `"NOT_CONFIGURED"`) {
		t.Fatalf("esperado status NOT_CONFIGURED, veio: %s", w.Body.String())
	}
}

func TestOpenWASession_Upstream503_ReturnsUnavailableStatus(t *testing.T) {
	w := doOpenWASessionRequestWithUpstreamStub(t, http.StatusServiceUnavailable, `no healthy upstream`)
	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("GET session com OpenWA 503: esperado 503, veio %d: %s", w.Code, w.Body.String())
	}
	if !containsRaw(w.Body.String(), `"UNAVAILABLE"`) {
		t.Fatalf("esperado status UNAVAILABLE, veio: %s", w.Body.String())
	}
	if containsRaw(w.Body.String(), `"NOT_CONFIGURED"`) {
		t.Fatalf("não deveria reportar NOT_CONFIGURED quando erro é upstream 503: %s", w.Body.String())
	}
}

func containsRaw(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
