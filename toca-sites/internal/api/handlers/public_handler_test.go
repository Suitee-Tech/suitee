package handlers

// Testes unitários do PublicHandler (CreateView e CreateLead).
// Os serviços concretos são construídos com repositórios fake definidos abaixo
// para evitar qualquer dependência de infraestrutura. ZERO mockgen/gomock.

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-sites/internal/domain/site"
	"github.com/oginoino/toca/toca-sites/internal/services"
)

// ---------------------------------------------------------------------------
// Fakes de repositório para o pacote handlers (escopo de teste)
// ---------------------------------------------------------------------------

// fakeSiteRepo implementa site.SiteRepository em memória.
type fakeSiteRepo struct {
	byTenant map[string]*site.Site
	pages    map[string][]site.Page
}

func newFakeSiteRepo() *fakeSiteRepo {
	return &fakeSiteRepo{
		byTenant: map[string]*site.Site{},
		pages:    map[string][]site.Page{},
	}
}

func (f *fakeSiteRepo) GetByTenant(_ context.Context, tenantID string) (*site.Site, error) {
	if s, ok := f.byTenant[tenantID]; ok {
		cp := *s
		return &cp, nil
	}
	return nil, site.ErrNotFound
}

func (f *fakeSiteRepo) FindBySlug(_ context.Context, slug string) (*site.Site, error) {
	for _, s := range f.byTenant {
		if s.Slug == slug {
			if !s.Enabled {
				return nil, site.ErrSiteDisabled
			}
			cp := *s
			return &cp, nil
		}
	}
	return nil, site.ErrNotFound
}

func (f *fakeSiteRepo) Create(_ context.Context, s *site.Site) error {
	if s.ID == "" {
		s.ID = "site-" + s.TenantID
	}
	cp := *s
	f.byTenant[s.TenantID] = &cp
	return nil
}

func (f *fakeSiteRepo) Update(_ context.Context, s *site.Site) error {
	cp := *s
	f.byTenant[s.TenantID] = &cp
	return nil
}

func (f *fakeSiteRepo) SlugTaken(_ context.Context, tenantID, slug string) (bool, error) {
	for t, s := range f.byTenant {
		if s.Slug == slug && t != tenantID {
			return true, nil
		}
	}
	return false, nil
}

func (f *fakeSiteRepo) SetPayloadTenantID(_ context.Context, _, _, _ string) error { return nil }

func (f *fakeSiteRepo) ListPages(_ context.Context, tenantID, _ string) ([]site.Page, error) {
	return append([]site.Page{}, f.pages[tenantID]...), nil
}

func (f *fakeSiteRepo) GetPage(_ context.Context, tenantID, _ string, key site.PageKey) (*site.Page, error) {
	for _, p := range f.pages[tenantID] {
		if p.Key == key {
			cp := p
			return &cp, nil
		}
	}
	return nil, site.ErrNotFound
}

func (f *fakeSiteRepo) UpsertPages(_ context.Context, tenantID, siteID string, pages []site.Page) error {
	f.pages[tenantID] = append(f.pages[tenantID], pages...)
	return nil
}

// fakeListingRepo implementa site.ListingRepository em memória.
type fakeListingRepo struct {
	byKey map[string]*site.Listing
}

func newFakeListingRepo() *fakeListingRepo {
	return &fakeListingRepo{byKey: map[string]*site.Listing{}}
}

func lKey(tenantID, propertyID string) string { return tenantID + "|" + propertyID }

func (f *fakeListingRepo) Upsert(_ context.Context, l *site.Listing) (*site.Listing, error) {
	if l.ID == "" {
		l.ID = "listing-" + l.PropertyID
	}
	cp := *l
	f.byKey[lKey(l.TenantID, l.PropertyID)] = &cp
	return l, nil
}

func (f *fakeListingRepo) GetByProperty(_ context.Context, tenantID, propertyID string) (*site.Listing, error) {
	if l, ok := f.byKey[lKey(tenantID, propertyID)]; ok {
		cp := *l
		return &cp, nil
	}
	return nil, site.ErrNotFound
}

func (f *fakeListingRepo) SeoSlugTaken(_ context.Context, _, _, _ string) (bool, error) {
	return false, nil
}

func (f *fakeListingRepo) MarkUnpublished(_ context.Context, tenantID, propertyID string) (*site.Listing, error) {
	if l, ok := f.byKey[lKey(tenantID, propertyID)]; ok {
		l.Status = site.ListingUnpublished
		cp := *l
		return &cp, nil
	}
	return nil, site.ErrNotFound
}

func (f *fakeListingRepo) SetPayloadDocID(_ context.Context, _, _, _ string) error { return nil }

func (f *fakeListingRepo) GetPublishedForPublic(_ context.Context, tenantID, siteID, propertyID string) (*site.PublicListing, error) {
	for _, l := range f.byKey {
		if l.TenantID == tenantID && l.SiteID == siteID && l.PropertyID == propertyID && l.Status == site.ListingPublished {
			return &site.PublicListing{
				ListingID: l.ID, PropertyID: l.PropertyID,
				SiteID: l.SiteID, TenantID: l.TenantID,
				SeoSlug: l.SeoSlug, Enabled: true,
			}, nil
		}
	}
	return nil, site.ErrNotFound
}

func (f *fakeListingRepo) CountPublished(_ context.Context, _ string) (int64, error) { return 0, nil }
func (f *fakeListingRepo) ListByTenant(_ context.Context, _ string, _, _ int64) ([]site.Listing, error) {
	return nil, nil
}

// fakeEngagementRepo implementa site.EngagementRepository em memória.
type fakeEngagementRepo struct {
	views     []site.ListingView
	leads     []site.Lead
	createErr error
	dupLead   *site.Lead
}

func (f *fakeEngagementRepo) CreateView(_ context.Context, v *site.ListingView) error {
	if f.createErr != nil {
		return f.createErr
	}
	f.views = append(f.views, *v)
	return nil
}

func (f *fakeEngagementRepo) StatsForListing(_ context.Context, _, propertyID string, _ time.Time) (*site.ListingStats, error) {
	return &site.ListingStats{PropertyID: propertyID}, nil
}

func (f *fakeEngagementRepo) StatsForSite(_ context.Context, _ string, _ time.Time) (*site.SiteStats, error) {
	return &site.SiteStats{}, nil
}

func (f *fakeEngagementRepo) CreateLead(_ context.Context, l *site.Lead) error {
	if f.createErr != nil {
		return f.createErr
	}
	f.leads = append(f.leads, *l)
	return nil
}

func (f *fakeEngagementRepo) UpdateLead(_ context.Context, l *site.Lead) error {
	for i := range f.leads {
		if f.leads[i].ID == l.ID {
			f.leads[i] = *l
		}
	}
	return nil
}

func (f *fakeEngagementRepo) FindDuplicateLead(_ context.Context, _, _, _, _ string, _ time.Time) (*site.Lead, error) {
	if f.dupLead != nil {
		cp := *f.dupLead
		return &cp, nil
	}
	return nil, site.ErrNotFound
}

func (f *fakeEngagementRepo) ListLeads(_ context.Context, _ string, _, _ int64) ([]site.Lead, int64, error) {
	return f.leads, int64(len(f.leads)), nil
}

// fakeLeadSink implementa site.LeadSink (CRM).
type fakeLeadSink struct {
	err error
}

func (f *fakeLeadSink) CreateLead(_ context.Context, tenantID string, _ site.Lead) (string, error) {
	if f.err != nil {
		return "", f.err
	}
	return "crm-" + tenantID, nil
}

// fakeBusH implementa services.ReliablePublisher para os handlers.
type fakeBusH struct{ err error }

func (f *fakeBusH) PublishReliable(_ context.Context, _ events.Event) error { return f.err }

// ---------------------------------------------------------------------------
// Helpers de setup
// ---------------------------------------------------------------------------

// publicSite cria um site habilitado no repositório e retorna o slug.
func newPublicSetup() (*fakeSiteRepo, *fakeListingRepo, *fakeEngagementRepo, *services.EngagementService) {
	siteRepo := newFakeSiteRepo()
	listRepo := newFakeListingRepo()
	engRepo := &fakeEngagementRepo{}

	tenantID := uuid.NewString()
	siteID := "site-" + tenantID
	slug := "imobiliaria-teste"

	// Registra o site habilitado no repositório fake
	siteRepo.byTenant[tenantID] = &site.Site{
		ID: siteID, TenantID: tenantID,
		Slug: slug, Enabled: true,
	}

	// Registra um listing publicado
	propertyID := "11111111-1111-1111-1111-111111111111"
	listRepo.byKey[lKey(tenantID, propertyID)] = &site.Listing{
		ID:         "listing-1",
		TenantID:   tenantID,
		SiteID:     siteID,
		PropertyID: propertyID,
		SeoSlug:    "apto-teste",
		Status:     site.ListingPublished,
	}

	svc := services.NewEngagementService(siteRepo, listRepo, engRepo, &fakeLeadSink{}, &fakeBusH{}, "suitee.com.br")
	return siteRepo, listRepo, engRepo, svc
}

// newGinContext cria um contexto gin de teste com body JSON opcional.
func newGinContext(method, path string, body interface{}) (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)

	var req *http.Request
	if body != nil {
		b, _ := json.Marshal(body)
		req = httptest.NewRequest(method, path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
	} else {
		req = httptest.NewRequest(method, path, nil)
	}
	c.Request = req
	return c, w
}

// ---------------------------------------------------------------------------
// Testes do CreateView
// ---------------------------------------------------------------------------

func TestPublicHandler_CreateView_Sucesso(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/views", map[string]any{
		"property_id": "11111111-1111-1111-1111-111111111111",
		"path":        "/imoveis/apto-teste",
	})
	// Host resolve para o slug "imobiliaria-teste.suitee.com.br"
	c.Request.Header.Set("X-Site-Host", "imobiliaria-teste.suitee.com.br")

	h.CreateView(c)

	if w.Code != http.StatusAccepted {
		t.Fatalf("esperado 202, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateView_PayloadInvalido(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)

	// Envia JSON malformado
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader("{nao-eh-json"))
	c.Request.Header.Set("Content-Type", "application/json")

	h.CreateView(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateView_SiteNaoEncontrado(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/views", map[string]any{
		"property_id": "11111111-1111-1111-1111-111111111111",
	})
	// Host não corresponde a nenhum site
	c.Request.Header.Set("X-Site-Host", "desconhecido.suitee.com.br")

	h.CreateView(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, veio %d — body: %s", w.Code, w.Body)
	}
}

// ---------------------------------------------------------------------------
// Testes do CreateLead
// ---------------------------------------------------------------------------

func TestPublicHandler_CreateLead_Sucesso(t *testing.T) {
	_, _, engRepo, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "João Silva",
		"email":            "joao@example.com",
		"accepted_contact": true,
	})
	c.Request.Header.Set("X-Site-Host", "imobiliaria-teste.suitee.com.br")

	h.CreateLead(c)

	if w.Code != http.StatusCreated {
		t.Fatalf("esperado 201, veio %d — body: %s", w.Code, w.Body)
	}
	if len(engRepo.leads) != 1 {
		t.Fatalf("esperado 1 lead gravado, veio %d", len(engRepo.leads))
	}
}

func TestPublicHandler_CreateLead_PayloadInvalido(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)

	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodPost, "/", strings.NewReader("{json ruim"))
	c.Request.Header.Set("Content-Type", "application/json")

	h.CreateLead(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateLead_SemConsentimento(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "Ana Souza",
		"email":            "ana@example.com",
		"accepted_contact": false, // sem consentimento → 400
	})
	c.Request.Header.Set("X-Site-Host", "imobiliaria-teste.suitee.com.br")

	h.CreateLead(c)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("esperado 400, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateLead_SiteNaoEncontrado(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "Carlos Lima",
		"email":            "carlos@example.com",
		"accepted_contact": true,
	})
	c.Request.Header.Set("X-Site-Host", "naoexiste.suitee.com.br")

	h.CreateLead(c)

	if w.Code != http.StatusNotFound {
		t.Fatalf("esperado 404, veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateLead_CRMFalha_Retorna502(t *testing.T) {
	siteRepo := newFakeSiteRepo()
	listRepo := newFakeListingRepo()
	engRepo := &fakeEngagementRepo{}

	tenantID := uuid.NewString()
	siteID := "site-" + tenantID
	siteRepo.byTenant[tenantID] = &site.Site{
		ID: siteID, TenantID: tenantID,
		Slug: "crm-fail-site", Enabled: true,
	}

	// CRM com erro
	crmErr := &fakeLeadSink{err: http.ErrHandlerTimeout}
	svc := services.NewEngagementService(siteRepo, listRepo, engRepo, crmErr, &fakeBusH{}, "suitee.com.br")
	h := NewPublicHandler(svc)

	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "Pedro Costa",
		"email":            "pedro@example.com",
		"accepted_contact": true,
	})
	c.Request.Header.Set("X-Site-Host", "crm-fail-site.suitee.com.br")

	h.CreateLead(c)

	// CRM falhou → lead gravado como "failed" → handler retorna 502
	if w.Code != http.StatusBadGateway {
		t.Fatalf("esperado 502 (CRM indisponível), veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateLead_Duplicado_Retorna200(t *testing.T) {
	siteRepo := newFakeSiteRepo()
	listRepo := newFakeListingRepo()
	engRepo := &fakeEngagementRepo{}

	tenantID := uuid.NewString()
	siteID := "site-" + tenantID
	siteRepo.byTenant[tenantID] = &site.Site{
		ID: siteID, TenantID: tenantID,
		Slug: "dup-site", Enabled: true,
	}

	// Injeta lead duplicado já existente
	dupID := uuid.NewString()
	engRepo.dupLead = &site.Lead{
		ID:       dupID,
		TenantID: tenantID,
		Status:   site.LeadProcessed,
	}

	svc := services.NewEngagementService(siteRepo, listRepo, engRepo, nil, &fakeBusH{}, "suitee.com.br")
	h := NewPublicHandler(svc)

	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "Maria Alves",
		"email":            "maria@example.com",
		"accepted_contact": true,
	})
	c.Request.Header.Set("X-Site-Host", "dup-site.suitee.com.br")

	h.CreateLead(c)

	// Lead duplicado → 200 (não 201)
	if w.Code != http.StatusOK {
		t.Fatalf("esperado 200 (duplicado), veio %d — body: %s", w.Code, w.Body)
	}
}

func TestPublicHandler_CreateLead_Honeypot_Retorna202(t *testing.T) {
	_, _, _, svc := newPublicSetup()
	h := NewPublicHandler(svc)
	c, w := newGinContext(http.MethodPost, "/api/v1/sites/public/leads", map[string]any{
		"name":             "Bot",
		"email":            "bot@example.com",
		"accepted_contact": true,
		"website":          "http://spam.example.com", // honeypot preenchido
	})
	c.Request.Header.Set("X-Site-Host", "imobiliaria-teste.suitee.com.br")

	h.CreateLead(c)

	// Bot é descartado silenciosamente com 202
	if w.Code != http.StatusAccepted {
		t.Fatalf("esperado 202 (honeypot), veio %d — body: %s", w.Code, w.Body)
	}
}
