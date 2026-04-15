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
)

// BaseClient handles common HTTP operations for internal service-to-service calls
type BaseClient struct {
	BaseURL    string
	HTTPClient *http.Client
}

// NewBaseClient creates a new base client for internal calls
func NewBaseClient(baseURL string) *BaseClient {
	return &BaseClient{
		BaseURL: baseURL,
		HTTPClient: &http.Client{
			Timeout: 5 * time.Second, // Timeout of 5s
		},
	}
}

func (c *BaseClient) Do(ctx context.Context, method, path string, body interface{}) (*http.Response, error) {
	internalKey := os.Getenv("INTERNAL_API_KEY")
	if internalKey == "" {
		return nil, fmt.Errorf("INTERNAL_API_KEY is not set")
	}

	if c.BaseURL == "" {
		return nil, fmt.Errorf("BaseURL is not configured for internal call to %s", path)
	}

	url := c.BaseURL + path

	var reqBody io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("failed to marshal body: %w", err)
		}
		reqBody = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, url, reqBody)
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}

	req.Header.Set("X-Internal-Key", internalKey)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	// Propagate traceparent
	// (we'll implement this properly when OTEL is added)
	traceparent := ctx.Value("traceparent")
	if tp, ok := traceparent.(string); ok && tp != "" {
		req.Header.Set("traceparent", tp)
	}

	// Simple retry mechanism
	var resp *http.Response
	var doErr error
	maxRetries := 3
	for attempt := 0; attempt < maxRetries; attempt++ {
		resp, doErr = c.HTTPClient.Do(req)
		if doErr == nil && resp.StatusCode < 500 {
			return resp, nil
		}
		
		// If it's the last attempt, break
		if attempt == maxRetries-1 {
			break
		}

		// Close response body if it's not nil to prevent leaks
		if resp != nil {
			resp.Body.Close()
		}

		// Backoff before retry
		time.Sleep(time.Duration(100*attempt) * time.Millisecond)
	}

	if doErr != nil {
		return nil, fmt.Errorf("request failed after retries: %w", doErr)
	}

	return resp, nil
}
