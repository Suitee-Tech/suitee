package handlers

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-core/internal/domain/core/settings"
	service "github.com/oginoino/toca-core/internal/services"
	"github.com/oginoino/toca/pkg/auth"
	pkgctx "github.com/oginoino/toca/pkg/context"
)

// newSettingsRouter monta um gin.Engine com SettingsHandler e tenant fixo.
func newSettingsRouter(h *SettingsHandler, tenant string) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(withTenant(tenant))

	r.GET("/company-settings", h.GetCompanySettings)
	r.PUT("/company-settings", h.UpdateCompanySettings)
	r.GET("/company-settings/appearance", h.GetAppearance)
	r.PUT("/company-settings/appearance", h.UpdateAppearance)
	r.GET("/company-settings/permissions", h.GetPermissions)
	r.PUT("/company-settings/permissions", h.UpdatePermissions)
	r.GET("/company-settings/notifications", h.GetNotifications)
	r.PUT("/company-settings/notifications", h.UpdateNotifications)
	r.GET("/company-settings/webhooks", h.ListWebhooks)
	r.POST("/company-settings/webhooks", h.CreateWebhook)
	r.PUT("/company-settings/webhooks/:id", h.UpdateWebhook)
	r.DELETE("/company-settings/webhooks/:id", h.DeleteWebhook)
	r.GET("/company-settings/api-keys", h.ListAPIKeys)
	r.POST("/company-settings/api-keys", h.CreateAPIKey)
	r.DELETE("/company-settings/api-keys/:id", h.RevokeAPIKey)
	r.GET("/company-settings/access-profiles", h.ListAccessProfiles)
	r.POST("/company-settings/access-profiles", h.CreateAccessProfile)
	r.PUT("/company-settings/access-profiles/:profile_id", h.UpdateAccessProfile)
	r.DELETE("/company-settings/access-profiles/:profile_id", h.DeleteAccessProfile)

	return r
}

func newSettingsHandlerForTestFull(t *testing.T) *SettingsHandler {
	t.Helper()
	svc := service.NewSettingsService(
		fakeCompanyRepo{}, fakeAppearanceRepo{},
		&fakePermissionsRepo{matrix: permissionMatrix()},
		fakeNotificationRepo{},
		newFakeWebhookRepo(),
		newFakeAPIKeyRepo(),
		nil,
	)
	return NewSettingsHandler(svc)
}

// --- GetCompanySettings ---

func TestSettingsHandler_GetCompanySettings_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetAppearance ---

func TestSettingsHandler_GetAppearance_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings/appearance", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- UpdateCompanySettings ---

func TestSettingsHandler_UpdateCompanySettings_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"name":"Imobiliária Teste","timezone":"America/Sao_Paulo"}`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateCompanySettings_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`invalid-json`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateCompanySettings_FusoInvalido(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"timezone":"Fuso/Invalido"}`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	// ErrInvalidTimezone → 400
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para fuso inválido, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- UpdateAppearance ---

func TestSettingsHandler_UpdateAppearance_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"primary_color":"#ffffff","secondary_color":"#000000"}`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings/appearance", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateAppearance_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`invalid-json`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings/appearance", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetPermissions ---

func TestSettingsHandler_GetPermissions_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings/permissions", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- UpdatePermissions ---

func TestSettingsHandler_UpdatePermissions_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	// defaultRole deve ser um papel funcional válido (json tag: "defaultRole")
	// permissions null/vazio é aceito (NormalizePermissionMatrix trata nil como vazio)
	body := bytes.NewBufferString(`{"defaultRole":"corretor"}`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings/permissions", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdatePermissions_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPut, "/company-settings/permissions", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- GetNotifications / UpdateNotifications ---

func TestSettingsHandler_GetNotifications_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings/notifications", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateNotifications_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"email_enabled":true}`)
	req := httptest.NewRequest(http.MethodPut, "/company-settings/notifications", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateNotifications_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPut, "/company-settings/notifications", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- CreateWebhook / UpdateWebhook ---

func TestSettingsHandler_CreateWebhook_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"url":"https://example.com/hook","events":["lead.created"],"active":true}`)
	req := httptest.NewRequest(http.MethodPost, "/company-settings/webhooks", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_CreateWebhook_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPost, "/company-settings/webhooks", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateWebhook_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPut, "/company-settings/webhooks/wh-1", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- ListAPIKeys / CreateAPIKey ---

func TestSettingsHandler_ListAPIKeys_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings/api-keys", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_CreateAPIKey_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	body := bytes.NewBufferString(`{"name":"minha-chave"}`)
	req := httptest.NewRequest(http.MethodPost, "/company-settings/api-keys", body)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_CreateAPIKey_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPost, "/company-settings/api-keys", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

// --- ListAccessProfiles / CreateAccessProfile / UpdateAccessProfile / DeleteAccessProfile ---

func TestSettingsHandler_ListAccessProfiles_OK(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/company-settings/access-profiles", nil))

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_CreateAccessProfile_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPost, "/company-settings/access-profiles", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_UpdateAccessProfile_BadRequest(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	req := httptest.NewRequest(http.MethodPut, "/company-settings/access-profiles/p1", bytes.NewBufferString(`invalid`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

func TestSettingsHandler_DeleteAccessProfile_NotFound(t *testing.T) {
	h := newSettingsHandlerForTestFull(t)
	r := newSettingsRouter(h, tenantTeste)

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodDelete, "/company-settings/access-profiles/perfil-inexistente", nil))

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404 para perfil inexistente, obteve %d: %s", rec.Code, rec.Body.String())
	}
}

type rlsCheckCompanyRepo struct {
	sawTenant string
}

func (r *rlsCheckCompanyRepo) GetByTenantID(ctx context.Context, tenantID string) (*settings.CompanySettings, error) {
	r.sawTenant, _ = pkgctx.GetTenantID(ctx)
	return &settings.CompanySettings{TenantID: tenantID, Timezone: "America/Manaus"}, nil
}
func (r *rlsCheckCompanyRepo) Upsert(context.Context, *settings.CompanySettings) error { return nil }

type rlsCheckNotifRepo struct {
	sawTenant string
}

func (r *rlsCheckNotifRepo) GetByTenantID(ctx context.Context, tenantID string) (*settings.NotificationSettings, error) {
	r.sawTenant, _ = pkgctx.GetTenantID(ctx)
	return &settings.NotificationSettings{TenantID: tenantID}, nil
}
func (r *rlsCheckNotifRepo) Upsert(context.Context, *settings.NotificationSettings) error {
	return nil
}

func TestSettingsHandler_InternalRoutes_PropagateTenantContextForRLS(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-internal-key")
	t.Setenv("INTERNAL_SERVICE_KEYS", "")
	auth.ReloadServiceKeyRegistry()

	compRepo := &rlsCheckCompanyRepo{}
	notifRepo := &rlsCheckNotifRepo{}
	svc := service.NewSettingsService(compRepo, fakeAppearanceRepo{}, &fakePermissionsRepo{}, notifRepo, newFakeWebhookRepo(), newFakeAPIKeyRepo(), nil)
	h := NewSettingsHandler(svc)

	gin.SetMode(gin.TestMode)
	r := gin.New()
	coreInternal := r.Group("/core/internal")
	coreInternal.Use(auth.RequireInternalKey())
	coreInternal.GET("/tenant-settings", h.GetTenantTimezoneInternal)
	coreInternal.GET("/notification-settings", h.GetNotificationSettingsInternal)

	reqTZ := httptest.NewRequest(http.MethodGet, "/core/internal/tenant-settings?tenant_id=tenant-rls", nil)
	reqTZ.Header.Set("X-Internal-Key", "test-internal-key")
	recTZ := httptest.NewRecorder()
	r.ServeHTTP(recTZ, reqTZ)
	if recTZ.Code != http.StatusOK || compRepo.sawTenant != "tenant-rls" {
		t.Fatalf("tenant-settings: code=%d sawTenant=%q body=%s", recTZ.Code, compRepo.sawTenant, recTZ.Body.String())
	}

	reqNotif := httptest.NewRequest(http.MethodGet, "/core/internal/notification-settings?tenant_id=tenant-rls", nil)
	reqNotif.Header.Set("X-Internal-Key", "test-internal-key")
	recNotif := httptest.NewRecorder()
	r.ServeHTTP(recNotif, reqNotif)
	if recNotif.Code != http.StatusOK || notifRepo.sawTenant != "tenant-rls" {
		t.Fatalf("notification-settings: code=%d sawTenant=%q body=%s", recNotif.Code, notifRepo.sawTenant, recNotif.Body.String())
	}
}

type statefulCompanyRepo struct {
	stored *settings.CompanySettings
}

func (r *statefulCompanyRepo) GetByTenantID(context.Context, string) (*settings.CompanySettings, error) {
	if r.stored == nil {
		return nil, nil
	}
	copyVal := *r.stored
	if r.stored.MonthlySalesGoal != nil {
		goal := *r.stored.MonthlySalesGoal
		copyVal.MonthlySalesGoal = &goal
	}
	return &copyVal, nil
}

func (r *statefulCompanyRepo) Upsert(_ context.Context, s *settings.CompanySettings) error {
	copyVal := *s
	if s.MonthlySalesGoal != nil {
		goal := *s.MonthlySalesGoal
		copyVal.MonthlySalesGoal = &goal
	}
	r.stored = &copyVal
	return nil
}

func TestSettingsHandler_UpdateCompanySettings_MonthlySalesGoal(t *testing.T) {
	repo := &statefulCompanyRepo{}
	svc := service.NewSettingsService(repo, fakeAppearanceRepo{}, &fakePermissionsRepo{}, fakeNotificationRepo{}, newFakeWebhookRepo(), newFakeAPIKeyRepo(), nil)
	r := newSettingsRouter(NewSettingsHandler(svc), tenantTeste)

	// Rejeita meta negativa com 400.
	negReq := httptest.NewRequest(http.MethodPut, "/company-settings", bytes.NewBufferString(`{"monthlySalesGoal":-500}`))
	negReq.Header.Set("Content-Type", "application/json")
	negRec := httptest.NewRecorder()
	r.ServeHTTP(negRec, negReq)
	if negRec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400 para meta negativa, obteve %d: %s", negRec.Code, negRec.Body.String())
	}

	// Salva meta positiva.
	saveReq := httptest.NewRequest(http.MethodPut, "/company-settings", bytes.NewBufferString(`{"monthlySalesGoal":2500000}`))
	saveReq.Header.Set("Content-Type", "application/json")
	saveRec := httptest.NewRecorder()
	r.ServeHTTP(saveRec, saveReq)
	if saveRec.Code != http.StatusOK {
		t.Fatalf("esperava 200 ao salvar meta, obteve %d: %s", saveRec.Code, saveRec.Body.String())
	}
	if repo.stored == nil || repo.stored.MonthlySalesGoal == nil || *repo.stored.MonthlySalesGoal != 2500000 {
		t.Fatalf("meta não persistida corretamente: %+v", repo.stored)
	}

	// Patch parcial sem monthlySalesGoal preserva o valor salvo.
	partialReq := httptest.NewRequest(http.MethodPut, "/company-settings", bytes.NewBufferString(`{"currency":"BRL"}`))
	partialReq.Header.Set("Content-Type", "application/json")
	partialRec := httptest.NewRecorder()
	r.ServeHTTP(partialRec, partialReq)
	if partialRec.Code != http.StatusOK {
		t.Fatalf("esperava 200 no patch parcial, obteve %d: %s", partialRec.Code, partialRec.Body.String())
	}
	if repo.stored.MonthlySalesGoal == nil || *repo.stored.MonthlySalesGoal != 2500000 {
		t.Fatalf("patch parcial apagou monthlySalesGoal: %+v", repo.stored)
	}

	// Enviar 0 limpa a meta.
	clearReq := httptest.NewRequest(http.MethodPut, "/company-settings", bytes.NewBufferString(`{"monthlySalesGoal":0}`))
	clearReq.Header.Set("Content-Type", "application/json")
	clearRec := httptest.NewRecorder()
	r.ServeHTTP(clearRec, clearReq)
	if clearRec.Code != http.StatusOK {
		t.Fatalf("esperava 200 ao limpar meta, obteve %d: %s", clearRec.Code, clearRec.Body.String())
	}
	if repo.stored.MonthlySalesGoal != nil {
		t.Fatalf("esperava monthlySalesGoal=nil após 0, obteve %v", *repo.stored.MonthlySalesGoal)
	}
}
