package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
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
