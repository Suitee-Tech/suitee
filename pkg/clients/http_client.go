package clients

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/oginoino/toca/pkg/metrics"
	"github.com/sony/gobreaker"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

type HeaderSetter func(h http.Header)

type HTTPClient struct {
	BaseURL    string
	HTTPClient *http.Client
	breaker    *gobreaker.CircuitBreaker
	headers    HeaderSetter
}

type HTTPClientOption func(*HTTPClient)

func WithHeaders(setter HeaderSetter) HTTPClientOption {
	return func(c *HTTPClient) {
		c.headers = setter
	}
}

func WithTimeout(timeout time.Duration) HTTPClientOption {
	return func(c *HTTPClient) {
		if c.HTTPClient == nil {
			c.HTTPClient = &http.Client{}
		}
		c.HTTPClient.Timeout = timeout
	}
}

func NewHTTPClient(baseURL string, opts ...HTTPClientOption) *HTTPClient {
	c := &HTTPClient{
		BaseURL: baseURL,
		HTTPClient: &http.Client{
			Timeout: 10 * time.Second,
		},
	}
	for _, opt := range opts {
		opt(c)
	}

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
	c.breaker = cb
	metrics.SetCircuitBreakerState(baseURL, int64(cb.State()))

	return c
}

func (c *HTTPClient) Do(ctx context.Context, method, path string, body interface{}) (*http.Response, error) {
	if c.BaseURL == "" {
		return nil, fmt.Errorf("BaseURL is not configured for call to %s", path)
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

			if body != nil {
				req.Header.Set("Content-Type", "application/json")
			}

			if c.headers != nil {
				c.headers(req.Header)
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
				resp.Body.Close()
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
		resp.Body.Close()
		return nil, fmt.Errorf("upstream returned status: %d", resp.StatusCode)
	})
	if err != nil {
		return nil, err
	}

	return out.(*http.Response), nil
}

