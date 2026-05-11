package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"
)

// ContractSignatoryDTO mirrors toca-deal/internal/domain/contract.Signatory.
// Only fields actually consumed by other services are listed; extra fields in
// the JSON payload are ignored by the decoder.
type ContractSignatoryDTO struct {
	ID                 string   `json:"id"`
	Name               string   `json:"name"`
	Email              string   `json:"email"`
	Role               string   `json:"role"`
	PhoneNumber        string   `json:"phone_number,omitempty"`
	Documentation      string   `json:"documentation,omitempty"`
	Birthday           string   `json:"birthday,omitempty"`
	ClicksignSignerKey *string  `json:"clicksign_signer_key,omitempty"`
	AuthMethods        []string `json:"auth_methods,omitempty"`
	SignedAt           *string  `json:"signed_at,omitempty"`
}

type ContractDTO struct {
	ID          string                 `json:"id"`
	DisplayID   string                 `json:"display_id,omitempty"`
	DealID      string                 `json:"deal_id,omitempty"`
	Type        string                 `json:"type"`
	Status      string                 `json:"status,omitempty"`
	StartDate   time.Time              `json:"start_date"`
	EndDate     *time.Time             `json:"end_date,omitempty"`
	TenantID    string                 `json:"tenant_id"`
	Content     string                 `json:"content,omitempty"`
	Signatories []ContractSignatoryDTO `json:"signatories,omitempty"`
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
