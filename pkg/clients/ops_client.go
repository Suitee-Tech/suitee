package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"
)

type MaintenanceTicket struct {
	ID            string     `json:"id"`
	Type          string     `json:"type"`
	Category      string     `json:"category"`
	Status        string     `json:"status"`
	Priority      string     `json:"priority"`
	Description   string     `json:"description"`
	PropertyTitle string     `json:"property_title"`
	CreatedAt     time.Time  `json:"created_at"`
	CompletedAt   *time.Time `json:"completed_at,omitempty"`
}

type OpsClient struct {
	BaseClient *BaseClient
}

func NewOpsClient() *OpsClient {
	return &OpsClient{
		BaseClient: NewBaseClient(os.Getenv("OPS_SERVICE_URL")),
	}
}

// CreateMaintenanceTicketRequest represents the payload for creating a ticket
type CreateMaintenanceTicketRequest struct {
	TenantID      string `json:"tenant_id"`
	Type          string `json:"type"`
	Category      string `json:"category"`
	PropertyID    string `json:"property_id"`
	PropertyTitle string `json:"property_title"`
	Requester     string `json:"requester"`
	Status        string `json:"status"`
	Priority      string `json:"priority"`
	Description   string `json:"description"`
}

// CreateMaintenanceTicket creates a maintenance ticket in ops service
func (c *OpsClient) CreateMaintenanceTicket(ctx context.Context, req CreateMaintenanceTicketRequest) (*MaintenanceTicket, error) {
	path := "/api/v1/ops/internal/maintenance-tickets"
	resp, err := c.BaseClient.Do(ctx, http.MethodPost, path, req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ops service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data *MaintenanceTicket `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

// ListMaintenanceTicketsByProperty lists maintenance tickets for a given property
func (c *OpsClient) ListMaintenanceTicketsByProperty(ctx context.Context, propertyID string) ([]*MaintenanceTicket, error) {
	path := fmt.Sprintf("/api/v1/ops/internal/properties/%s/maintenance-tickets", propertyID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ops service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*MaintenanceTicket `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}
