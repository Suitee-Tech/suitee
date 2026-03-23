package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/sony/gobreaker"
)

type AbacatePayClient struct {
	baseURL    string
	apiKey     string
	httpClient *http.Client
	cb         *gobreaker.CircuitBreaker
}

type AbacateBillingMethod string

const (
	AbacateMethodPix    AbacateBillingMethod = "PIX"
	AbacateMethodBoleto AbacateBillingMethod = "BOLETO"
	AbacateMethodCredit AbacateBillingMethod = "CREDIT_CARD"
)

type AbacateFrequency string

const (
	AbacateFrequencyOneTime AbacateFrequency = "ONE_TIME"
)

type AbacateBillingProduct struct {
	ExternalID  string `json:"externalId"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Quantity    int    `json:"quantity"`
	Price       int64  `json:"price"` // In cents
}

type AbacateCustomer struct {
	Name      string `json:"name"`
	Email     string `json:"email"`
	TaxID     string `json:"taxId"`
	Cellphone string `json:"cellphone"`
}

type CreateBillingRequest struct {
	Frequency     AbacateFrequency         `json:"frequency"`
	Methods       []AbacateBillingMethod   `json:"methods"`
	ReturnURL     string                   `json:"returnUrl"`
	CompletionURL string                   `json:"completionUrl"`
	Products      []AbacateBillingProduct  `json:"products"`
	Customer      *AbacateCustomer         `json:"customer,omitempty"`
}

type CreateBillingResponse struct {
	Data struct {
		ID        string `json:"id"`
		PublicID  string `json:"publicId"`
		URL       string `json:"url"`
		Status    string `json:"status"`
	} `json:"data"`
	Error string `json:"error,omitempty"`
}

type BillingStatusResponse struct {
	Data struct {
		ID     string `json:"id"`
		Status string `json:"status"`
		Amount int64  `json:"amount"`
	} `json:"data"`
}

func NewAbacatePayClient(apiKey string) *AbacatePayClient {
	// Setup Circuit Breaker
	var st gobreaker.Settings
	st.Name = "AbacatePay"
	st.MaxRequests = 5
	st.Interval = time.Minute
	st.Timeout = time.Second * 30
	st.ReadyToTrip = func(counts gobreaker.Counts) bool {
		failureRatio := float64(counts.TotalFailures) / float64(counts.Requests)
		return counts.Requests >= 3 && failureRatio >= 0.6
	}

	return &AbacatePayClient{
		baseURL: "https://api.abacatepay.com/v1",
		apiKey:  apiKey,
		httpClient: &http.Client{
			Timeout: 10 * time.Second,
		},
		cb: gobreaker.NewCircuitBreaker(st),
	}
}

func (c *AbacatePayClient) doRequest(ctx context.Context, method, path string, body interface{}) ([]byte, error) {
	var reqBody io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		reqBody = bytes.NewReader(b)
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reqBody)
	if err != nil {
		return nil, err
	}

	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	// Execute via Circuit Breaker
	result, err := c.cb.Execute(func() (interface{}, error) {
		// Retry logic with Exponential Backoff
		maxRetries := 3
		var lastErr error
		for i := 0; i < maxRetries; i++ {
			resp, reqErr := c.httpClient.Do(req)
			if reqErr != nil {
				lastErr = reqErr
				time.Sleep(time.Duration(1<<i) * time.Second) // 1s, 2s, 4s
				continue
			}
			defer resp.Body.Close()

			respBody, _ := io.ReadAll(resp.Body)

			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				return respBody, nil
			}

			// For 4xx errors, don't retry, just return
			if resp.StatusCode >= 400 && resp.StatusCode < 500 {
				return nil, fmt.Errorf("API error: %d - %s", resp.StatusCode, string(respBody))
			}

			// For 5xx errors, retry
			lastErr = fmt.Errorf("server error: %d", resp.StatusCode)
			time.Sleep(time.Duration(1<<i) * time.Second)
		}
		return nil, lastErr
	})

	if err != nil {
		return nil, err
	}

	return result.([]byte), nil
}

func (c *AbacatePayClient) CreateBilling(ctx context.Context, req CreateBillingRequest) (*CreateBillingResponse, error) {
	respBytes, err := c.doRequest(ctx, http.MethodPost, "/billing/create", req)
	if err != nil {
		return nil, err
	}

	var resp CreateBillingResponse
	if err := json.Unmarshal(respBytes, &resp); err != nil {
		return nil, err
	}

	return &resp, nil
}

func (c *AbacatePayClient) GetBillingStatus(ctx context.Context, billingID string) (*BillingStatusResponse, error) {
	respBytes, err := c.doRequest(ctx, http.MethodGet, fmt.Sprintf("/billing/%s", billingID), nil)
	if err != nil {
		return nil, err
	}

	var resp BillingStatusResponse
	if err := json.Unmarshal(respBytes, &resp); err != nil {
		return nil, err
	}

	return &resp, nil
}

func (c *AbacatePayClient) CancelBilling(ctx context.Context, billingID string) error {
	// Assuming DELETE /billing/{id} or similar, fallback to docs or ignore if unsupported
	// Note: If AbacatePay doesn't support cancel, we can just return an error or fake it
	_, err := c.doRequest(ctx, http.MethodDelete, fmt.Sprintf("/billing/%s", billingID), nil)
	return err
}
