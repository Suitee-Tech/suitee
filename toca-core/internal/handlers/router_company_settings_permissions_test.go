package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/app"
	"github.com/oginoino/toca-core/internal/domain/core/settings"
	service "github.com/oginoino/toca-core/internal/services"
	"github.com/oginoino/toca/pkg/config"
)

// P0 / A1 — as seis leituras de /company-settings não tinham NENHUMA guarda de
// permissão, enquanto as escritas correspondentes tinham. Este teste sobe o
// router real (SetupRouter) e prova duas coisas por rota:
//
//  1. sem a permissão exigida => 403 (antes: 200 com o segredo/matriz no corpo);
//  2. com a permissão exigida => 200 (a guarda não quebrou a rota legítima).
//
// O request usa a credencial interna (INTERNAL_API_KEY + X-Tenant-Id), que
// entra no middleware autenticado com functional_role "service" — nunca root.
// Assim o teste mede exatamente o RequirePermission, sem precisar forjar JWT.

const (
	internalKeyTest = "test-internal-key"
	tenantTeste     = "11111111-1111-1111-1111-111111111111"
)

// --- fakes adicionais (os de webhook/api-key/matriz ficam no arquivo de
// isolamento de tenant, mesmo pacote) ---------------------------------------

type fakeCompanyRepo struct{}

func (fakeCompanyRepo) GetByTenantID(context.Context, string) (*settings.CompanySettings, error) {
	return nil, nil
}
func (fakeCompanyRepo) Upsert(context.Context, *settings.CompanySettings) error { return nil }

type fakeAppearanceRepo struct{}

func (fakeAppearanceRepo) GetByTenantID(context.Context, string) (*settings.AppearanceSettings, error) {
	return nil, nil
}
func (fakeAppearanceRepo) Upsert(context.Context, *settings.AppearanceSettings) error { return nil }

type fakeNotificationRepo struct{}

func (fakeNotificationRepo) GetByTenantID(context.Context, string) (*settings.NotificationSettings, error) {
	return nil, nil
}
func (fakeNotificationRepo) Upsert(context.Context, *settings.NotificationSettings) error { return nil }

// permissionMatrix monta a matriz do tenant a partir da matriz default e
// concede apenas as permissões pedidas ao papel "service".
func permissionMatrix(granted ...string) *settings.RolePermissions {
	perms := settings.BuildDefaultMatrix()
	for i := range perms {
		for _, g := range granted {
			if perms[i].ID == g {
				perms[i].Roles["service"] = true
			}
		}
	}
	return &settings.RolePermissions{
		TenantID:    tenantTeste,
		DefaultRole: "corretor",
		Permissions: perms,
	}
}

func newRouterForTest(t *testing.T, matrix *settings.RolePermissions) *gin.Engine {
	t.Helper()
	svc := service.NewSettingsService(
		fakeCompanyRepo{},
		fakeAppearanceRepo{},
		&fakePermissionsRepo{matrix: matrix},
		fakeNotificationRepo{},
		newFakeWebhookRepo(settings.WebhookEndpoint{
			ID: "wh-teste", TenantID: tenantTeste, URL: "https://a.example/hook", Secret: "whsec_nao_pode_vazar",
		}),
		newFakeAPIKeyRepo(settings.APIKey{ID: "key-teste", TenantID: tenantTeste, Name: "chave", IsActive: true}),
		nil,
	)
	cfg := &app.Config{
		BaseConfig: config.BaseConfig{
			AppMode:   "test",
			JWT:       config.JWTConfig{SupabaseJWKSURL: ""},
			RateLimit: config.RateLimitConfig{RPS: 1000, Burst: 1000},
		},
	}
	return SetupRouter(cfg, nil, nil, svc, nil, nil)
}

func doInternalGet(t *testing.T, r *gin.Engine, path string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("X-Internal-Key", internalKeyTest)
	req.Header.Set("X-Tenant-Id", tenantTeste)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestCompanySettingsReads_ExigemPermissao(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", internalKeyTest)

	// Somente as leituras que expõem SEGREDO ou o MAPA DE AUTORIZAÇÃO.
	//
	// `GET ""` (dados gerais) e `GET /appearance` são legíveis por qualquer
	// membro de propósito: o ThemeContext do frontend
	// (toka/src/shared/context/ThemeContext.tsx:207-208) carrega ambos para
	// TODO usuário autenticado para aplicar o white-label. Guardá-los apagaria
	// logo/cores para corretor/financeiro/auditor — regressão funcional que a
	// revisão não pede. Cobertos pelo teste abaixo.
	cases := []struct {
		nome       string
		path       string
		permission string
	}{
		{"matriz de permissões", "/api/v1/company-settings/permissions", "settings:manage_permissions"},
		{"notifications", "/api/v1/company-settings/notifications", "settings:manage_notifications"},
		{"webhooks (expõe o secret)", "/api/v1/company-settings/webhooks", "settings:manage_integrations"},
		{"api keys", "/api/v1/company-settings/api-keys", "settings:manage_integrations"},
	}

	for _, tc := range cases {
		t.Run(tc.nome, func(t *testing.T) {
			// (1) papel sem NENHUMA das permissões de settings => 403.
			rSemPermissao := newRouterForTest(t, permissionMatrix())
			rec := doInternalGet(t, rSemPermissao, tc.path)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("LEITURA SEM GUARDA: GET %s sem %q devolveu %d: %s",
					tc.path, tc.permission, rec.Code, rec.Body.String())
			}

			// (2) com a permissão correta => 200 (e sem o secret no corpo).
			rComPermissao := newRouterForTest(t, permissionMatrix(tc.permission))
			rec = doInternalGet(t, rComPermissao, tc.path)
			if rec.Code != http.StatusOK {
				t.Fatalf("GET %s com %q deveria ser 200, veio %d: %s",
					tc.path, tc.permission, rec.Code, rec.Body.String())
			}
		})
	}
}

// A permissão exigida tem de ser ESPECÍFICA: ter settings:manage_general não
// pode abrir a matriz de permissões nem a listagem de integrações.
func TestCompanySettingsReads_NaoAceitamPermissaoErrada(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", internalKeyTest)

	r := newRouterForTest(t, permissionMatrix("settings:manage_general"))

	// `/appearance` saiu da lista: é branding legível por membro (ver
	// TestCompanySettingsBranding_AcessivelPorMembro).
	for _, path := range []string{
		"/api/v1/company-settings/permissions",
		"/api/v1/company-settings/webhooks",
		"/api/v1/company-settings/api-keys",
		"/api/v1/company-settings/notifications",
	} {
		rec := doInternalGet(t, r, path)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("GET %s aceitou settings:manage_general como credencial suficiente (%d): %s",
				path, rec.Code, rec.Body.String())
		}
	}
}

// Mesmo com a permissão de integrações, a resposta da listagem não pode
// carregar o signing secret (defesa em profundidade do P0/A1).
func TestListarWebhooks_ComPermissaoNaoVazaSecret(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", internalKeyTest)

	r := newRouterForTest(t, permissionMatrix("settings:manage_integrations"))
	rec := doInternalGet(t, r, "/api/v1/company-settings/webhooks")

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, veio %d: %s", rec.Code, rec.Body.String())
	}
	var lista []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &lista); err != nil {
		t.Fatalf("resposta inválida: %v (%s)", err, rec.Body.String())
	}
	if len(lista) != 1 {
		t.Fatalf("esperava 1 webhook, veio %d: %s", len(lista), rec.Body.String())
	}
	if _, existe := lista[0]["secret"]; existe {
		t.Fatalf("o secret não pode ser serializado: %s", rec.Body.String())
	}
}

// TestCompanySettingsBranding_AcessivelPorMembro garante que os dois GETs de
// branding NÃO regridem para quem não tem `settings:manage_*`: o tema
// white-label é aplicado a todos os usuários da empresa.
func TestCompanySettingsBranding_AcessivelPorMembro(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Setenv("INTERNAL_API_KEY", internalKeyTest)

	r := newRouterForTest(t, permissionMatrix())

	for _, path := range []string{"/api/v1/company-settings", "/api/v1/company-settings/appearance"} {
		rec := doInternalGet(t, r, path)
		if rec.Code != http.StatusOK {
			t.Fatalf("REGRESSÃO DE WHITE-LABEL: GET %s sem permissão de settings devolveu %d: %s",
				path, rec.Code, rec.Body.String())
		}
	}
}
