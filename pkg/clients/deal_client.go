package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"
)

type ContractDTO struct {
	ID        string     `json:"id"`
	Type      string     `json:"type"`
	StartDate time.Time  `json:"start_date"`
	EndDate   *time.Time `json:"end_date,omitempty"`
	TenantID  string     `json:"tenant_id"`
}

type DealClient struct {
	BaseClient *BaseClient
}

func NewDealClient() *DealClient {
	return &DealClient{
		BaseClient: NewBaseClient(os.Getenv("DEAL_SERVICE_URL")),
	}
}

func (c *DealClient) GetContract(ctx context.Context, tenantID, contractID string) (*ContractDTO, error) {
	path := fmt.Sprintf("/api/v1/deal/internal/contracts/%s?tenant_id=%s", contractID, tenantID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("deal service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data ContractDTO `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return &response.Data, nil
}

