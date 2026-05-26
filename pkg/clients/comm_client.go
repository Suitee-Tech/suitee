package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"

	"github.com/oginoino/toca/pkg/domain"
)

type CommClient struct {
	BaseClient *BaseClient
}

func NewCommClient() *CommClient {
	return &CommClient{
		BaseClient: NewBaseClient(os.Getenv("COMM_SERVICE_URL")),
	}
}

type EnsureChannelRequest struct {
	TenantID     domain.TenantID `json:"tenant_id"`
	DealID       string          `json:"deal_id"`
	Participants []string        `json:"participants"`
}

type ChannelResponse struct {
	ID           string   `json:"id"`
	Participants []string `json:"participants"`
}

// EnsureChannelForDeal creates or gets a channel for a deal
func (c *CommClient) EnsureChannelForDeal(ctx context.Context, req EnsureChannelRequest) (*ChannelResponse, error) {
	path := "/api/v1/comm/internal/channels/ensure"
	resp, err := c.BaseClient.Do(ctx, http.MethodPost, path, req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("comm service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data *ChannelResponse `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

// ListChannelsByParticipant lists channels for a participant across all tenants
func (c *CommClient) ListChannelsByParticipant(ctx context.Context, accountID string) ([]*ChannelResponse, error) {
	path := fmt.Sprintf("/api/v1/comm/internal/channels?participant=%s", accountID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("comm service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*ChannelResponse `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

type PushNotificationRequest struct {
	AccountID string      `json:"account_id"`
	Title     string      `json:"title"`
	Message   string      `json:"message"`
	Type      string      `json:"type"`
	Link      string      `json:"link,omitempty"`
	Data      interface{} `json:"data,omitempty"`
}

// PushInAppNotification pushes an in-app notification
func (c *CommClient) PushInAppNotification(ctx context.Context, accountID string, req PushNotificationRequest) error {
	path := fmt.Sprintf("/api/v1/comm/internal/notifications/%s", accountID)
	resp, err := c.BaseClient.Do(ctx, http.MethodPost, path, req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return fmt.Errorf("comm service returned status: %d", resp.StatusCode)
	}

	return nil
}

type SendNotificationRequest struct {
	Type      string `json:"type"`
	Recipient string `json:"recipient"`
	Subject   string `json:"subject,omitempty"`
	Content   string `json:"content"`
}

func (c *CommClient) SendNotification(ctx context.Context, req SendNotificationRequest) error {
	path := "/api/v1/notifications/send"
	resp, err := c.BaseClient.Do(ctx, http.MethodPost, path, req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return fmt.Errorf("comm service returned status: %d", resp.StatusCode)
	}
	return nil
}
