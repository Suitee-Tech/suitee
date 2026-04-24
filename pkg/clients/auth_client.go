package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
)

type AuthClient struct {
	BaseClient *BaseClient
}

func NewAuthClient() *AuthClient {
	return &AuthClient{
		BaseClient: NewBaseClient(os.Getenv("AUTH_SERVICE_URL")),
	}
}

type CompanyMemberDetail struct {
	AccountID      string `json:"account_id"`
	Email          string `json:"email"`
	Name           string `json:"name"`
	AvatarURL      string `json:"avatar_url"`
	Profile        string `json:"profile"`
	FunctionalRole string `json:"functional_role"`
}

func (c *AuthClient) ListCompanyMembersInternal(ctx context.Context, companyID string, functionalRole string) ([]CompanyMemberDetail, error) {
	path := fmt.Sprintf("/api/v1/auth/internal/companies/%s/members", companyID)
	if functionalRole != "" {
		path += fmt.Sprintf("?functional_role=%s", functionalRole)
	}

	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []CompanyMemberDetail `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}
