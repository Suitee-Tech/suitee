package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/redis/go-redis/v9"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/propagation"
)

type CoreClient struct {
	BaseURL    string
	HTTPClient *http.Client
	rdb        *redis.Client
}

type MyPermissions struct {
	FunctionalRole string   `json:"functional_role"`
	Profile        string   `json:"profile"`
	Permissions    []string `json:"permissions"`
}

func NewCoreClient() *CoreClient {
	var rdb *redis.Client
	if uri := os.Getenv("REDIS_URI"); uri != "" {
		if opts, err := redis.ParseURL(uri); err == nil {
			rdb = redis.NewClient(opts)
		}
	}

	return &CoreClient{
		BaseURL: os.Getenv("CORE_SERVICE_URL"),
		HTTPClient: &http.Client{
			Timeout: 5 * time.Second,
		},
		rdb: rdb,
	}
}

func (c *CoreClient) GetMyPermissions(ctx context.Context) (*MyPermissions, error) {
	tenantID, _ := appCtx.GetTenantID(ctx)
	accountID, _ := appCtx.GetAccountID(ctx)
	if tenantID != "" && accountID != "" && c.rdb != nil {
		key := fmt.Sprintf("perms:%s:%s", tenantID, accountID)
		cached, err := c.rdb.Get(ctx, key).Result()
		if err == nil && cached != "" {
			var out MyPermissions
			if err := json.Unmarshal([]byte(cached), &out); err == nil {
				return &out, nil
			}
		}
	}

	token, err := appCtx.GetAuthToken(ctx)
	if err != nil {
		return nil, err
	}
	if c.BaseURL == "" {
		return nil, fmt.Errorf("CORE_SERVICE_URL is not set")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+"/api/v1/me/permissions", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	otel.GetTextMapPropagator().Inject(ctx, propagation.HeaderCarrier(req.Header))

	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("core service returned status: %d", resp.StatusCode)
	}

	var out MyPermissions
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		return nil, err
	}

	if tenantID != "" && accountID != "" && c.rdb != nil {
		key := fmt.Sprintf("perms:%s:%s", tenantID, accountID)
		if b, err := json.Marshal(out); err == nil {
			_ = c.rdb.Set(ctx, key, string(b), 30*time.Second).Err()
		}
	}

	return &out, nil
}

