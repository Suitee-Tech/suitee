package clients

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"

	"github.com/oginoino/toca/pkg/metrics"
	"github.com/sony/gobreaker"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

// BaseClient handles common HTTP operations for internal service-to-service calls
type BaseClient struct {
	BaseURL        string
	HTTPClient     *http.Client
	InternalAPIKey string
	breaker        *gobreaker.CircuitBreaker
}

// NewBaseClient creates a new base client for internal calls
func NewBaseClient(baseURL string) *BaseClient {
	internalAPIKey := os.Getenv("INTERNAL_API_KEY")
	cb := gobreaker.NewCircuitBreaker(gobreaker.Settings{
		Name:        baseURL,
		MaxRequests: 3,
		Interval:    10 * time.Second,
		Timeout:     30 * time.Second,
		ReadyToTrip: func(counts gobreaker.Counts) bool {
			return counts.ConsecutiveFailures >= 5
		},
		OnStateChange: func(_ string, _ gobreaker.State, to gobreaker.State) {
			metrics.SetCircuitBreakerState(baseURL, int64(to))
		},
	})
	metrics.SetCircuitBreakerState(baseURL, int64(cb.State()))
	return &BaseClient{
		BaseURL: baseURL,
		HTTPClient: &http.Client{
			Timeout: 5 * time.Second, // Timeout of 5s
		},
		InternalAPIKey: internalAPIKey,
		breaker:        cb,
	}
}

func (c *BaseClient) Do(ctx context.Context, method, path string, body interface{}) (*http.Response, error) {
	internalKey := c.InternalAPIKey
	if internalKey == "" {
		return nil, fmt.Errorf("INTERNAL_API_KEY is not set")
	}

	if c.BaseURL == "" {
		return nil, fmt.Errorf("BaseURL is not configured for internal call to %s", path)
	}

	url := c.BaseURL + path
	var bodyBytes []byte
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("failed to marshal body: %w", err)
		}
		bodyBytes = b
	}

	out, err := c.breaker.Execute(func() (interface{}, error) {
		var resp *http.Response
		var doErr error
		maxRetries := 3
		for attempt := 0; attempt < maxRetries; attempt++ {
			var reqBody io.Reader
			if body != nil {
				reqBody = bytes.NewReader(bodyBytes)
			}

			req, err := http.NewRequestWithContext(ctx, method, url, reqBody)
			if err != nil {
				return nil, fmt.Errorf("failed to create request: %w", err)
			}

			req.Header.Set("X-Internal-Key", internalKey)
			if body != nil {
				req.Header.Set("Content-Type", "application/json")
			}

			otel.GetTextMapPropagator().Inject(ctx, propagation.HeaderCarrier(req.Header))

			resp, doErr = c.HTTPClient.Do(req)
			if doErr == nil && resp.StatusCode < 500 {
				return resp, nil
			}

			if attempt == maxRetries-1 {
				break
			}

			if resp != nil {
				drainAndClose(resp.Body)
			}

			// Stop once the caller's deadline is blown — another attempt (plus
			// its backoff sleep) only piles load on a slow upstream and can't
			// beat the request deadline anyway. Keeps a slow internal hop (e.g.
			// financial-preview -> deal) from eating the whole route budget.
			if ctx.Err() != nil {
				break
			}

			backoff := 100 * time.Millisecond
			for i := 0; i < attempt; i++ {
				backoff *= 4
			}
			time.Sleep(backoff)
		}

		if doErr != nil {
			return nil, fmt.Errorf("request failed after retries: %w", doErr)
		}

		if resp == nil {
			return nil, fmt.Errorf("request failed with unknown error")
		}
		return nil, formatUpstreamStatusError(resp)
	})
	if err != nil {
		return nil, err
	}
	return out.(*http.Response), nil
}
