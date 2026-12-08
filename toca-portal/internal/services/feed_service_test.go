package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	psync "github.com/oginoino/toca/toca-portal/internal/domain/sync"
	"github.com/oginoino/toca/toca-portal/internal/services/mapper"
)

type feedCacheFake struct {
	setErr error
	cache  *integration.FeedCache
}

func (f *feedCacheFake) Get(context.Context, string) (*integration.FeedCache, error) {
	return f.cache, nil
}
func (f *feedCacheFake) Set(_ context.Context, cache *integration.FeedCache) error {
	if f.setErr != nil {
		return f.setErr
	}
	f.cache = cache
	return nil
}

func TestFeedServiceFetchPropertiesPaginatesAndUsesCoreTypeFilter(t *testing.T) {
	firstPage := make([]mapper.PropertyData, 200)
	for i := range firstPage {
		firstPage[i] = mapper.PropertyData{ID: "apartment-" + strconv.Itoa(i), Status: "published", PropertyType: "apartment", ListingType: "sale"}
	}
	secondPage := []mapper.PropertyData{{ID: "apartment-200", Status: "published", PropertyType: "apartment", ListingType: "sale"}}
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		query := r.URL.Query()
		if query.Get("type") != "apartment" || query.Get("property_type") != "" {
			t.Fatalf("expected Core `type` filter, got query %s", r.URL.RawQuery)
		}
		var data []mapper.PropertyData
		if query.Get("offset") == "0" {
			data = firstPage
		} else if query.Get("offset") == "200" {
			data = secondPage
		} else {
			t.Fatalf("unexpected offset %q", query.Get("offset"))
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"data": data, "total": 201})
	}))
	defer server.Close()

	service := NewFeedService(&feedCacheFake{}, server.URL, "internal-key")
	integ := &integration.PortalIntegration{
		TenantID: "tenant-1",
		PropertyFilter: integration.FeedPropertyFilter{
			PropertyTypes: []string{"apartment"},
		},
	}
	got, err := service.fetchProperties(context.Background(), integ)
	if err != nil {
		t.Fatalf("fetchProperties failed: %v", err)
	}
	if len(got) != 201 || requests != 2 {
		t.Fatalf("expected 201 properties over 2 requests, got %d over %d", len(got), requests)
	}
}

func TestFeedServiceGenerateAndCachePropagatesCacheError(t *testing.T) {
	cacheErr := errors.New("cache unavailable")
	cache := &feedCacheFake{setErr: cacheErr}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()

	service := NewFeedService(cache, server.URL, "internal-key")
	integ := &integration.PortalIntegration{
		ID:              "integration-1",
		TenantID:        "tenant-1",
		Portal:          integration.PortalVivaReal,
		FeedFormat:      "vrsync",
		ContactName:     "Imobiliária",
		ContactEmail:    "contato@example.com",
		ContactPhone:    "11999999999",
		PublicationType: "STANDARD",
	}
	_, _, _, err := service.GenerateAndCacheFeed(context.Background(), integ)
	if err == nil || !errors.Is(err, cacheErr) {
		t.Fatalf("expected cache error, got %v", err)
	}
}

func TestFeedAdapterForUnknownPortalFailsClosed(t *testing.T) {
	adapter := feedAdapterFor(&integration.PortalIntegration{Portal: integration.PortalChavesNaMao, FeedFormat: "provider_xml"})
	if _, _, _, err := adapter.Render(nil, "", "", "", "STANDARD"); err == nil {
		t.Fatal("unknown provider XML contract must fail closed")
	}
}

func TestFeedServiceFilterSupportsMultipleValues(t *testing.T) {
	// Keep this test focused on the local predicate; it protects against
	// reintroducing the old "first filter value only" behavior.
	property := mapper.PropertyData{Status: "published", PropertyType: "house", ListingType: "rent"}
	filter := integration.FeedPropertyFilter{PropertyTypes: []string{"apartment", "house"}, ListingTypes: []string{"rent"}}
	if !propertyMatchesFilter(property, filter) {
		t.Fatal("property should match one of the configured values")
	}
	if propertyMatchesFilter(property, integration.FeedPropertyFilter{PropertyTypes: []string{"apartment"}}) {
		t.Fatal("property should not match a different type")
	}
}

func TestFeedURLQueryEscapesCoreEndpoint(t *testing.T) {
	query := url.Values{}
	query.Set("type", "apartment")
	query.Set("listing_type", "rent")
	if query.Encode() != "listing_type=rent&type=apartment" {
		t.Fatalf("unexpected query encoding: %s", query.Encode())
	}
}

func TestGetCachedFeedRejectsMissingOrBlankCache(t *testing.T) {
	integ := &integration.PortalIntegration{ID: "integ-1", TenantID: "tenant-1"}
	svc := NewFeedService(&feedCacheFake{}, "http://core.local", "k")

	if _, err := svc.GetCachedFeed(context.Background(), integ); !errors.Is(err, ErrFeedNotReady) {
		t.Fatalf("expected ErrFeedNotReady for nil cache, got %v", err)
	}

	svcEmpty := NewFeedService(&feedCacheFake{cache: &integration.FeedCache{
		IntegrationID: "integ-1",
		TenantID:      "tenant-1",
		Content:       []byte("   \n"),
	}}, "http://core.local", "k")
	if _, err := svcEmpty.GetCachedFeed(context.Background(), integ); !errors.Is(err, ErrFeedNotReady) {
		t.Fatalf("expected ErrFeedNotReady for whitespace cache, got %v", err)
	}
}

type fakePropIntegRepo struct {
	integ *integration.PortalIntegration
}

func (r *fakePropIntegRepo) Create(context.Context, *integration.PortalIntegration) error { return nil }
func (r *fakePropIntegRepo) GetByID(context.Context, string, string) (*integration.PortalIntegration, error) {
	cp := *r.integ
	return &cp, nil
}
func (r *fakePropIntegRepo) GetByIDAnyTenant(context.Context, string) (*integration.PortalIntegration, error) {
	cp := *r.integ
	return &cp, nil
}
func (r *fakePropIntegRepo) GetByFeedToken(context.Context, string) (*integration.PortalIntegration, error) {
	return nil, integration.ErrNotFound
}
func (r *fakePropIntegRepo) GetByTenantAndPortal(context.Context, string, integration.PortalType) (*integration.PortalIntegration, error) {
	return nil, nil
}
func (r *fakePropIntegRepo) ListByTenant(context.Context, string) ([]*integration.PortalIntegration, error) {
	cp := *r.integ
	return []*integration.PortalIntegration{&cp}, nil
}
func (r *fakePropIntegRepo) ListActive(context.Context) ([]*integration.PortalIntegration, error) {
	cp := *r.integ
	return []*integration.PortalIntegration{&cp}, nil
}
func (r *fakePropIntegRepo) Update(context.Context, string, *integration.PortalIntegration) error {
	return nil
}
func (r *fakePropIntegRepo) Delete(context.Context, string, string) error { return nil }

type fakePropSyncRepo struct{}

func (r *fakePropSyncRepo) Create(context.Context, *psync.PortalSync) error { return nil }
func (r *fakePropSyncRepo) GetByID(context.Context, string, string) (*psync.PortalSync, error) {
	return nil, integration.ErrNotFound
}
func (r *fakePropSyncRepo) ListByIntegrationID(context.Context, string, string, int64, int64) ([]*psync.PortalSync, int64, error) {
	return nil, 0, nil
}
func (r *fakePropSyncRepo) Update(context.Context, *psync.PortalSync) error { return nil }
func (r *fakePropSyncRepo) GetLatestByIntegrationID(context.Context, string, string) (*psync.PortalSync, error) {
	return nil, integration.ErrNotFound
}

type testEvent struct{ payload any }

func (e testEvent) Name() string     { return "property.updated" }
func (e testEvent) Payload() any     { return e.payload }
func (e testEvent) EventID() string  { return "" }

func TestPropertyEventConsumerCoalescesBurstUpdates(t *testing.T) {
	var fetches atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fetches.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer server.Close()

	integ := &integration.PortalIntegration{
		ID:         "integ-burst",
		TenantID:   "tenant-1",
		Portal:     integration.PortalVivaReal,
		FeedFormat: "vrsync",
		Status:     integration.IntegrationActive,
	}
	integRepo := &fakePropIntegRepo{integ: integ}
	feedSvc := NewFeedService(&feedCacheFake{}, server.URL, "k")
	syncSvc := NewSyncService(&fakePropSyncRepo{}, integRepo, feedSvc, nil)

	consumer := NewPropertyEventConsumer(integRepo, syncSvc).WithDebounce(25 * time.Millisecond)
	defer consumer.Close()

	ctx := appCtx.WithTenantID(context.Background(), "tenant-1")
	for i := 0; i < 20; i++ {
		evt := testEvent{payload: contracts.PropertyUpdatedEventPayload{
			TenantID:   "tenant-1",
			PropertyID: "prop-" + strconv.Itoa(i),
		}}
		if err := consumer.handle(ctx, evt); err != nil {
			t.Fatalf("handle failed: %v", err)
		}
	}

	deadline := time.Now().Add(2 * time.Second)
	for fetches.Load() == 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	time.Sleep(80 * time.Millisecond)

	if got := fetches.Load(); got != 1 {
		t.Fatalf("expected 20 burst events to coalesce into 1 feed fetch, got %d", got)
	}
}
