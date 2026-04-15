package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"
)

type Charge struct {
	ID             string     `json:"id"`
	Description    string     `json:"description"`
	ReferenceMonth string     `json:"reference_month"`
	Amount         float64    `json:"amount"`
	TotalAmount    float64    `json:"total_amount"`
	DueDate        time.Time  `json:"due_date"`
	Status         string     `json:"status"`
	PaymentURL     string     `json:"payment_url,omitempty"`
	PaidAt         *time.Time `json:"paid_at,omitempty"`
}

type FinancialClient struct {
	BaseClient *BaseClient
}

func NewFinancialClient() *FinancialClient {
	return &FinancialClient{
		BaseClient: NewBaseClient(os.Getenv("FINANCIAL_SERVICE_URL")),
	}
}

// ListChargesByCustomer lists charges by dealID, customerAccountID and role
func (c *FinancialClient) ListChargesByCustomer(ctx context.Context, dealID, accountID, role string) ([]*Charge, error) {
	path := fmt.Sprintf("/api/v1/financial/internal/deals/%s/charges?account_id=%s&role=%s", dealID, accountID, role)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*Charge `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

// ListChargesByDeal lists all charges for a deal
func (c *FinancialClient) ListChargesByDeal(ctx context.Context, dealID string) ([]*Charge, error) {
	path := fmt.Sprintf("/api/v1/financial/internal/deals/%s/charges", dealID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("financial service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*Charge `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}
