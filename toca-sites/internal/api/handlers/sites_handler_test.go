package handlers

// Testes unitários do SiteHandler (GetMe, Readiness, SaveMe, ListPages,
// UpdatePage, ListingURL, ListingStats, Resync, Stats, PortalListingURL,
// PortalSite, ReconcileMe, Leads).
// Usa os repositórios fakes definidos em public_handler_test.go (mesmo pacote).

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	pkgAuth "github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-sites/internal/domain/site"
	"github.com/oginoino/toca/toca-sites/internal/services"
)

// ---------------------------------------------------------------------------
// Fakes adicionais necessários para SiteService e SyncService
// ---------------------------------------------------------------------------

// fakeProjectionH implementa site.Projection (noop).
type fakeProjectionH struct{}

func (fakeProjectionH) EnsureTenant(_ context.Context, s *site.Site) (string, error) {
	return "payload-" + s.TenantID, nil
}
func (fakeProjectionH) UpsertListing(_ context.Context, _ *site.Site, l *site.Listing) (string, error) {
	return "doc-" + l.PropertyID, nil
}
func (fakeProjectionH) UnpublishListing(_ context.Context, _ *site.Site, _ *site.Listing) error {
	return nil
}
func (fakeProjectionH) UpsertPage(_ context.Context, _ *site.Site, _ site.Page) error { return nil }
func (fakeProjectionH) Revalidate(_ context.Context, _ string, _ []string) error       { return nil }

// fakePropertySource implementa site.PropertySource (noop para Resync).
type fakePropertySource struct {
	property *site.PropertySnapshot
	err      error
}

func (f *fakePropertySource) GetProperty(_ context.Context, _, _ string) (*site.PropertySnapshot, error) {
	return f.property, f.err
}

// fakeBusSvc implementa services.ReliablePublisher para os testes de sites.
type fakeBusSvc struct{}

func (fakeBusSvc) PublishReliable(_ context.Context, _ events.Event) error { return nil }

// ---------------------------------------------------------------------------
// Helper: constrói SiteService + SiteHandler com um tenant pré-cadastrado
// ---------------------------------------------------------------------------

type siteTestSetup struct {
	tenantID string
	siteRepo *fakeSiteRepo
	listRepo *fakeListingRepo
	engRepo  *fakeEngagementRepo
	siteSvc  *services.SiteService
	syncSvc  *services.SyncService
	handler  *SiteHandler
}

func newSiteSetup() *siteTestSetup {
	siteRepo := newFakeSiteRepo()
	listRepo := newFakeListingRepo()
	engRepo := &fakeEngagementRepo{}

	tenantID := uuid.NewString()
	siteID := "site-" + tenantID

	siteRepo.byTenant[tenantID] = &site.Site{
		ID: siteID, TenantID: tenantID,
		Slug: "imobiliaria-painel", Enabled: true,
	}

	propertyID := "22222222-2222-2222-2222-222222222222"
	listRepo.byKey[lKey(tenantID, propertyID)] = &site.Listing{
		ID:         "listing-painel",
		TenantID:   tenantID,
		SiteID:     siteID,
		PropertyID: propertyID,
		SeoSlug:    "apto-painel",
		Status:     site.ListingPublished,
	}

	proj := fakeProjectionH{}
	siteSvc := services.NewSiteService(siteRepo, listRepo, engRepo, proj, "suitee.com.br", "http")
	propSrc := &fakePropertySource{property: &site.PropertySnapshot{
		ID:                propertyID,
		Title:             "Apartamento Teste",
		Status:            "published",
		PublicationStatus: "published",
	}}
	syncSvc := services.NewSyncService(siteRepo, listRepo, propSrc, proj, fakeBusSvc{}, "suitee.com.br", "http")

	return &siteTestSetup{
		tenantID: tenantID,
		siteRepo: siteRepo,
		listRepo: listRepo,
		engRepo:  engRepo,
		siteSvc:  siteSvc,
		syncSvc:  syncSvc,
		handler:  NewSiteHandler(siteSvc, syncSvc),
	}
}

// setTenant injeta o tenant_id no contexto gin (simula middleware JWT).
func setTenant(c *gin.Context, tenantID string) {
	c.Set("tenant_id", tenantID)
}

// ---------------------------------------------------------------------------
// GetMe
// ---------------------------------------------------------------------------

func TestSiteHandler_GetMe_Sucesso(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/me", nil)
	setTenant(c, s.tenantID)

	s.handler.GetMe(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_GetMe_SemTenant_Retorna401(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/me", nil)
	// Não injeta tenant_id

	s.handler.GetMe(c)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// Readiness
// ---------------------------------------------------------------------------

func TestSiteHandler_Readiness_SemTenant_Retorna401(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/me/readiness", nil)

	s.handler.Readiness(c)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_Readiness_Sucesso(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/me/readiness", nil)
	setTenant(c, s.tenantID)

	s.handler.Readiness(c)

	// Site HTTP (não HTTPS) → readiness retorna 200 com ready=true
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// SaveMe
// ---------------------------------------------------------------------------

func TestSiteHandler_SaveMe_SemTenant_Retorna401(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodPut, "/sites/me", nil)

	s.handler.SaveMe(c)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("esperado 401, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_SaveMe_PayloadInvalido_Retorna400(t *testing.T) {
	s := newSiteSetup()

	gin.SetMode(gin.TestMode)
	w2 := newHTTPRecorder()
	c, _ := gin.CreateTestContext(w2)
	c.Request, _ = http.NewRequest(http.MethodPut, "/sites/me", badReader{})
	c.Request.Header.Set("Content-Type", "application/json")
	setTenant(c, s.tenantID)

	s.handler.SaveMe(c)

	if w2.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w2.Code, w2.Body)
	}
}

func TestSiteHandler_SaveMe_Sucesso(t *testing.T) {
	s := newSiteSetup()
	payload := map[string]any{
		"name": "Imobiliária Painel",
		"slug": "imobiliaria-painel",
	}
	c, w := newGinContext(http.MethodPut, "/sites/me", payload)
	setTenant(c, s.tenantID)

	s.handler.SaveMe(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// ListPages
// ---------------------------------------------------------------------------

func TestSiteHandler_ListPages_Sucesso(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/pages", nil)
	setTenant(c, s.tenantID)

	s.handler.ListPages(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// UpdatePage
// ---------------------------------------------------------------------------

func TestSiteHandler_UpdatePage_PayloadInvalido_Retorna400(t *testing.T) {
	s := newSiteSetup()

	gin.SetMode(gin.TestMode)
	w2 := newHTTPRecorder()
	c, _ := gin.CreateTestContext(w2)
	c.Request, _ = http.NewRequest(http.MethodPut, "/sites/pages/home", badReader{})
	c.Request.Header.Set("Content-Type", "application/json")
	setTenant(c, s.tenantID)
	c.Params = gin.Params{{Key: "key", Value: "home"}}

	s.handler.UpdatePage(c)

	if w2.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w2.Code, w2.Body)
	}
}

func TestSiteHandler_UpdatePage_Sucesso(t *testing.T) {
	s := newSiteSetup()
	payload := map[string]any{
		"title":    "Bem-vindos",
		"subtitle": "Encontre seu imóvel",
	}
	c, w := newGinContext(http.MethodPut, "/sites/pages/home", payload)
	setTenant(c, s.tenantID)
	c.Params = gin.Params{{Key: "key", Value: "home"}}

	s.handler.UpdatePage(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// ListingURL
// ---------------------------------------------------------------------------

func TestSiteHandler_ListingURL_Sucesso(t *testing.T) {
	s := newSiteSetup()
	propertyID := "22222222-2222-2222-2222-222222222222"
	c, w := newGinContext(http.MethodGet, "/sites/listings/"+propertyID+"/url", nil)
	setTenant(c, s.tenantID)
	c.Params = gin.Params{{Key: "propertyId", Value: propertyID}}

	s.handler.ListingURL(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// ListingStats
// ---------------------------------------------------------------------------

func TestSiteHandler_ListingStats_Sucesso(t *testing.T) {
	s := newSiteSetup()
	propertyID := "22222222-2222-2222-2222-222222222222"
	c, w := newGinContext(http.MethodGet, "/sites/listings/"+propertyID+"/stats", nil)
	setTenant(c, s.tenantID)
	c.Params = gin.Params{{Key: "propertyId", Value: propertyID}}

	s.handler.ListingStats(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// Resync
// ---------------------------------------------------------------------------

func TestSiteHandler_Resync_Sucesso(t *testing.T) {
	s := newSiteSetup()
	propertyID := "22222222-2222-2222-2222-222222222222"
	c, w := newGinContext(http.MethodPost, "/sites/listings/"+propertyID+"/resync", nil)
	setTenant(c, s.tenantID)
	c.Params = gin.Params{{Key: "propertyId", Value: propertyID}}

	s.handler.Resync(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// Stats
// ---------------------------------------------------------------------------

func TestSiteHandler_Stats_Sucesso(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/stats", nil)
	setTenant(c, s.tenantID)

	s.handler.Stats(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// PortalListingURL
// ---------------------------------------------------------------------------

func TestSiteHandler_PortalListingURL_TenantInvalido_Retorna400(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/listings/x/url", nil)
	c.Request.URL.RawQuery = "tenant_id=nao-eh-uuid&property_id=22222222-2222-2222-2222-222222222222"
	c.Params = gin.Params{{Key: "propertyId", Value: "22222222-2222-2222-2222-222222222222"}}

	s.handler.PortalListingURL(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_PortalListingURL_Sucesso(t *testing.T) {
	s := newSiteSetup()
	propertyID := "22222222-2222-2222-2222-222222222222"
	c, w := newGinContext(http.MethodGet, "/sites/listings/x/url", nil)
	c.Request.URL.RawQuery = "tenant_id=" + s.tenantID + "&property_id=" + propertyID
	c.Params = gin.Params{{Key: "propertyId", Value: propertyID}}

	s.handler.PortalListingURL(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_PortalListingURL_OmitSlugAndStatusOnDraft(t *testing.T) {
	s := newSiteSetup()
	propertyID := "22222222-2222-2222-2222-222222222222"
	s.listRepo.byKey[lKey(s.tenantID, propertyID)].Status = site.ListingUnpublished

	c, w := newGinContext(http.MethodGet, "/sites/portal/listing-url", nil)
	c.Request.URL.RawQuery = "tenant_id=" + s.tenantID + "&property_id=" + propertyID
	s.handler.PortalListingURL(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d", w.Code)
	}
	var env struct {
		Data map[string]any `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if env.Data["published"] != false {
		t.Fatalf("expected published=false, got %+v", env.Data)
	}
	if _, hasSlug := env.Data["seo_slug"]; hasSlug {
		t.Fatalf("draft seo_slug leaked: %+v", env.Data)
	}
	if _, hasStatus := env.Data["status"]; hasStatus {
		t.Fatalf("draft status leaked: %+v", env.Data)
	}
}

// ---------------------------------------------------------------------------
// ReconcileMe
// ---------------------------------------------------------------------------

func TestSiteHandler_ReconcileMe_SemReconciler_Retorna400(t *testing.T) {
	// SiteService sem reconciler → Reconcile retorna ValidationError
	s := newSiteSetup()
	c, w := newGinContext(http.MethodPost, "/sites/me/reconcile", nil)
	setTenant(c, s.tenantID)

	s.handler.ReconcileMe(c)

	// Sem reconciler: retorna erro de validação (400)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400 (sem reconciler), veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// PortalSite
// ---------------------------------------------------------------------------

func TestSiteHandler_PortalSite_TenantInvalido_Retorna400(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/portal/site", nil)
	c.Request.URL.RawQuery = "tenant_id=invalido"

	s.handler.PortalSite(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestSiteHandler_PortalSite_Sucesso(t *testing.T) {
	s := newSiteSetup()
	c, w := newGinContext(http.MethodGet, "/sites/portal/site", nil)
	c.Request.URL.RawQuery = "tenant_id=" + s.tenantID

	s.handler.PortalSite(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// Leads
// ---------------------------------------------------------------------------

func TestSiteHandler_Leads_Sucesso(t *testing.T) {
	s := newSiteSetup()

	// Injeta alguns leads no repositório para verificar paginação
	s.engRepo.leads = []site.Lead{
		{ID: "l1", TenantID: s.tenantID, Status: site.LeadProcessed},
		{ID: "l2", TenantID: s.tenantID, Status: site.LeadReceived},
	}

	c, w := newGinContext(http.MethodGet, "/sites/leads", nil)
	c.Request.URL.RawQuery = "limit=10&offset=0"
	setTenant(c, s.tenantID)

	s.handler.Leads(c)

	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d — body: %s", w.Code, w.Body)
	}
	var resp map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("resposta não é JSON: %v", err)
	}
}

// ---------------------------------------------------------------------------
// Helpers auxiliares
// ---------------------------------------------------------------------------

// newHTTPRecorder cria um ResponseRecorder (alias para evitar conflito de nome).
func newHTTPRecorder() *httptest.ResponseRecorder {
	return httptest.NewRecorder()
}

// badReader é um io.Reader que sempre falha, forçando ShouldBindJSON a errar.
type badReader struct{}

func (badReader) Read(_ []byte) (int, error) { return 0, http.ErrBodyNotAllowed }

func TestSiteHandler_PublicEntitlementAndCustomSEOGate(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")
	s := newSiteSetup()
	finSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"success": true,
			"data": map[string]any{
				"access_control_enabled": true,
				"entitled":               true,
				"status":                 "ACTIVE",
				"features":               []string{"crm", "sites"},
			},
		})
	}))
	defer finSrv.Close()
	s.siteSvc.WithFinancialClient(&clients.FinancialClient{BaseClient: clients.NewBaseClient(finSrv.URL)})

	// 1. PublicEntitlement reflete Starter: site_active=true, white_label=false, custom_seo=false, custom_domain=false
	c, w := newGinContext(http.MethodGet, "/api/v1/sites/internal/public-entitlement?tenant_id="+s.tenantID, nil)
	c.Set(pkgAuth.CtxInternalAuthKind, pkgAuth.InternalAuthService)
	c.Set(pkgAuth.CtxInternalAllowedScope, []string{s.tenantID})
	s.handler.PublicEntitlement(c)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200, veio %d (%s)", w.Code, w.Body.String())
	}
	var env struct {
		Data services.PublicSiteEntitlement `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("json inválido: %v", err)
	}
	if !env.Data.SiteActive || env.Data.WhiteLabel || env.Data.CustomSEO || env.Data.CustomDomain {
		t.Fatalf("Starter entitlement incorreto: %+v", env.Data)
	}

	// 2. Starter tentando salvar SEO personalizado deve receber 403 plan_upgrade_required
	c2, w2 := newGinContext(http.MethodPut, "/api/v1/sites/pages/about", map[string]any{
		"title":     "Sobre",
		"seo_title": "Título customizado Pro",
	})
	c2.Params = gin.Params{{Key: "key", Value: "about"}}
	setTenant(c2, s.tenantID)
	s.handler.UpdatePage(c2)
	if w2.Code != http.StatusForbidden {
		t.Fatalf("esperava 403 para SEO custom no Starter, veio %d (%s)", w2.Code, w2.Body.String())
	}
}
