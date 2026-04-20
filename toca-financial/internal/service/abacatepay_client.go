package service

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/oginoino/toca/pkg/clients"
)

type AbacatePayClient struct {
	baseURL string
	apiKey  string
	client  *clients.HTTPClient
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
	baseURL := "https://api.abacatepay.com/v1"
	return &AbacatePayClient{
		baseURL: baseURL,
		apiKey:  apiKey,
		client: clients.NewHTTPClient(baseURL, clients.WithHeaders(func(h http.Header) {
			h.Set("Authorization", "Bearer "+apiKey)
			h.Set("Accept", "application/json")
		})),
	}
}

func (c *AbacatePayClient) doRequest(ctx context.Context, method, path string, body interface{}) ([]byte, error) {
	resp, err := c.client.Do(ctx, method, path, body)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBody, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return respBody, nil
	}

	if resp.StatusCode >= 400 && resp.StatusCode < 500 {
		return nil, fmt.Errorf("API error: %d - %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}

	return nil, fmt.Errorf("server error: %d - %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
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
