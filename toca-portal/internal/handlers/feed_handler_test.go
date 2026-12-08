package handlers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	service "github.com/oginoino/toca/toca-portal/internal/services"
)

type handlerFakeFeedCache struct {
	cache *integration.FeedCache
}

func (f *handlerFakeFeedCache) Get(context.Context, string) (*integration.FeedCache, error) {
	return f.cache, nil
}
func (f *handlerFakeFeedCache) Set(context.Context, *integration.FeedCache) error { return nil }

func TestServeFeed_EmptyOrUnpopulatedCacheReturns503NoStore(t *testing.T) {
	gin.SetMode(gin.TestMode)
	integRepo := newFakeIntegrationRepo()
	integRepo.seed(&integration.PortalIntegration{
		ID:        "integ-1",
		TenantID:  "tenant-1",
		FeedToken: "tok-1",
		Status:    integration.IntegrationActive,
	})

	integSvc := service.NewIntegrationService(integRepo, "https://portal.toca.test")
	feedSvc := service.NewFeedService(&handlerFakeFeedCache{cache: nil}, "http://127.0.0.1:1", "k")
	h := NewFeedHandler(integSvc, feedSvc)

	r := gin.New()
	r.GET("/portals/feed/:token", h.ServeFeed)

	req := httptest.NewRequest(http.MethodGet, "/portals/feed/tok-1", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when cache is empty, got %d (%s)", w.Code, w.Body.String())
	}
	if cc := w.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("expected Cache-Control: no-store on 503, got %q", cc)
	}

	// Now populate cache and verify 200 OK XML + public cache header
	feedSvcOK := service.NewFeedService(&handlerFakeFeedCache{cache: &integration.FeedCache{
		IntegrationID: "integ-1",
		TenantID:      "tenant-1",
		Content:       []byte("<ListingDataFeed/>"),
	}}, "http://127.0.0.1:1", "k")
	hOK := NewFeedHandler(integSvc, feedSvcOK)
	rOK := gin.New()
	rOK.GET("/portals/feed/:token", hOK.ServeFeed)

	reqOK := httptest.NewRequest(http.MethodGet, "/portals/feed/tok-1", nil)
	wOK := httptest.NewRecorder()
	rOK.ServeHTTP(wOK, reqOK)
	if wOK.Code != http.StatusOK || wOK.Header().Get("Cache-Control") != "public, max-age=3600" {
		t.Fatalf("expected 200 + cache header, got %d %q", wOK.Code, wOK.Header().Get("Cache-Control"))
	}
}
