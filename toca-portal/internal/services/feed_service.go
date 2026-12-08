package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	"github.com/oginoino/toca/toca-portal/internal/services/mapper"
)

// ErrFeedNotReady indicates the feed XML cache has not been populated yet.
var ErrFeedNotReady = errors.New("feed cache not populated yet")

type FeedService struct {
	cacheRepo      integration.FeedCacheRepository
	coreServiceURL string
	internalKey    string
	httpClient     *http.Client
}

func NewFeedService(cacheRepo integration.FeedCacheRepository, coreServiceURL, internalKey string) *FeedService {
	return &FeedService{
		cacheRepo:      cacheRepo,
		coreServiceURL: coreServiceURL,
		internalKey:    internalKey,
		httpClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

// GetCachedFeed returns the cached XML feed for an integration
func (s *FeedService) GetCachedFeed(ctx context.Context, integ *integration.PortalIntegration) (string, error) {
	if integ == nil {
		return "", fmt.Errorf("integration is nil")
	}
	cache, err := s.cacheRepo.Get(ctx, integ.ID)
	if err != nil {
		return "", err
	}
	if cache == nil || strings.TrimSpace(string(cache.Content)) == "" {
		return "", ErrFeedNotReady
	}
	if cache.IntegrationID != "" && cache.IntegrationID != integ.ID {
		return "", fmt.Errorf("feed cache integration mismatch")
	}
	if cache.TenantID != "" && cache.TenantID != integ.TenantID {
		return "", fmt.Errorf("feed cache tenant mismatch")
	}
	if len(cache.Content) == 0 {
		return "", fmt.Errorf("feed cache is empty")
	}
	return string(cache.Content), nil
}

// GenerateAndCacheFeed fetches properties from toca-core and generates the VRSync XML feed
func (s *FeedService) GenerateAndCacheFeed(ctx context.Context, integ *integration.PortalIntegration) (int, int, int64, error) {
	// Fetch properties from toca-core
	properties, err := s.fetchProperties(ctx, integ)
	if err != nil {
		return 0, 0, 0, fmt.Errorf("failed to fetch properties: %w", err)
	}

	log.Printf("[FeedService] Fetched %d properties for tenant %s, portal %s", len(properties), integ.TenantID, integ.Portal)

	// Render through the provider adapter. Unknown/provider-specific contracts
	// fail closed instead of receiving a Grupo OLX VRSync payload by accident.
	adapter := feedAdapterFor(integ)
	xmlContent, successCount, failCount, err := adapter.Render(
		properties,
		integ.ContactName,
		integ.ContactEmail,
		integ.ContactPhone,
		integ.PublicationType,
	)
	if err != nil {
		return 0, 0, 0, fmt.Errorf("failed to generate %s XML: %w", adapter.Format(), err)
	}

	sizeBytes := int64(len(xmlContent))

	// Cache the generated XML
	cache := &integration.FeedCache{
		IntegrationID: integ.ID,
		TenantID:      integ.TenantID,
		Content:       []byte(xmlContent),
		UpdatedAt:     time.Now(),
	}
	if err := s.cacheRepo.Set(ctx, cache); err != nil {
		return 0, 0, 0, fmt.Errorf("failed to cache generated feed: %w", err)
	}

	return successCount, failCount, sizeBytes, nil
}

// fetchProperties calls toca-core API to get eligible properties for a tenant.
// The Core endpoint is cursor-like (limit/offset), so this method keeps reading
// pages until the last page and applies multi-value filters locally. This avoids
// silently dropping inventory above the old 1000-property limit.
func (s *FeedService) fetchProperties(ctx context.Context, integ *integration.PortalIntegration) ([]mapper.PropertyData, error) {
	if integ == nil {
		return nil, fmt.Errorf("integration is nil")
	}

	const pageSize = 200
	const maxPages = 500
	all := make([]mapper.PropertyData, 0)
	for page := 0; page < maxPages; page++ {
		query := url.Values{}
		query.Set("limit", strconv.Itoa(pageSize))
		query.Set("offset", strconv.Itoa(page*pageSize))

		// The Core API accepts the singular `type` query parameter. Only send a
		// server-side filter when it is unambiguous; multiple selections are
		// applied below against the complete page result.
		if len(integ.PropertyFilter.Statuses) == 0 {
			query.Set("status", "published")
		} else if len(integ.PropertyFilter.Statuses) == 1 {
			query.Set("status", integ.PropertyFilter.Statuses[0])
		}
		if len(integ.PropertyFilter.PropertyTypes) == 1 {
			query.Set("type", integ.PropertyFilter.PropertyTypes[0])
		}
		if len(integ.PropertyFilter.ListingTypes) == 1 {
			query.Set("listing_type", integ.PropertyFilter.ListingTypes[0])
		}

		endpoint := strings.TrimRight(s.coreServiceURL, "/") + "/api/v1/properties?" + query.Encode()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return nil, err
		}

		req.Header.Set("X-Internal-Key", s.internalKey)
		req.Header.Set("X-Tenant-Id", integ.TenantID)
		req.Header.Set("Content-Type", "application/json")

		resp, err := s.httpClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("failed to call toca-core: %w", err)
		}

		var result struct {
			Data  []mapper.PropertyData `json:"data"`
			Total int                   `json:"total"`
			Meta  struct {
				Total int `json:"total"`
			} `json:"meta"`
		}
		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
			resp.Body.Close()
			return nil, fmt.Errorf("toca-core returned status %d: %s", resp.StatusCode, string(body))
		}
		decodeErr := json.NewDecoder(resp.Body).Decode(&result)
		resp.Body.Close()
		if decodeErr != nil {
			return nil, fmt.Errorf("failed to decode properties response: %w", decodeErr)
		}

		for _, prop := range result.Data {
			if propertyMatchesFilter(prop, integ.PropertyFilter) {
				all = append(all, prop)
			}
		}

		total := result.Total
		if total == 0 {
			total = result.Meta.Total
		}
		if len(result.Data) < pageSize || (total > 0 && (page+1)*pageSize >= total) {
			return all, nil
		}
	}

	return nil, fmt.Errorf("toca-core pagination exceeded %d pages", maxPages)
}

func propertyMatchesFilter(prop mapper.PropertyData, filter integration.FeedPropertyFilter) bool {
	if len(filter.Statuses) > 0 && !contains(filter.Statuses, prop.Status) {
		return false
	}
	if len(filter.PropertyTypes) > 0 && !contains(filter.PropertyTypes, prop.PropertyType) {
		return false
	}
	if len(filter.ListingTypes) > 0 && !contains(filter.ListingTypes, prop.ListingType) {
		return false
	}
	if filter.MinPrice != nil && propertyMaxPrice(prop) < *filter.MinPrice {
		return false
	}
	if filter.MaxPrice != nil && propertyMinPrice(prop) > *filter.MaxPrice {
		return false
	}
	return true
}

func contains(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func propertyMaxPrice(prop mapper.PropertyData) float64 {
	max := 0.0
	if prop.Pricing.SalePrice != nil && prop.Pricing.SalePrice.CurrentAmount > max {
		max = prop.Pricing.SalePrice.CurrentAmount
	}
	if prop.Pricing.RentPrice != nil && prop.Pricing.RentPrice.CurrentAmount > max {
		max = prop.Pricing.RentPrice.CurrentAmount
	}
	return max
}

func propertyMinPrice(prop mapper.PropertyData) float64 {
	prices := make([]float64, 0, 2)
	if prop.Pricing.SalePrice != nil && prop.Pricing.SalePrice.CurrentAmount > 0 {
		prices = append(prices, prop.Pricing.SalePrice.CurrentAmount)
	}
	if prop.Pricing.RentPrice != nil && prop.Pricing.RentPrice.CurrentAmount > 0 {
		prices = append(prices, prop.Pricing.RentPrice.CurrentAmount)
	}
	if len(prices) == 0 {
		return 0
	}
	min := prices[0]
	for _, price := range prices[1:] {
		if price < min {
			min = price
		}
	}
	return min
}
