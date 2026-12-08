package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestScanDetectsMissingTenantOnInternalCalls(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample_client.go")
	src := `package clients
import (
	"context"
	"fmt"
)

type BadReq struct {
	ID string
}

type GoodReq struct {
	TenantID string
}

type Client struct{ BaseClient struct{} }
func (b *struct{}) Do(context.Context, string, string, any) {}
func (b *struct{}) DoWithTenant(context.Context, string, string, any, string) {}

func (c *Client) MissingTenant(ctx context.Context, dealID string) {
	_ = fmt.Sprintf("/api/v1/financial/internal/deals/%s/charges", dealID)
}

func (c *Client) WithQueryTenant(ctx context.Context, tenantID, dealID string) {
	_ = fmt.Sprintf("/api/v1/financial/internal/deals/%s/charges?tenant_id=%s", dealID, tenantID)
}

func (c *Client) WithBodyStruct(ctx context.Context, req GoodReq) {
	c.BaseClient.Do(ctx, "POST", "/api/v1/deal/internal/notify", req)
}

func (c *Client) WithDoTenant(ctx context.Context, tenantID string) {
	c.BaseClient.DoWithTenant(ctx, "POST", "/api/v1/deal/internal/ping", nil, tenantID)
}
`
	if err := os.WriteFile(path, []byte(src), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := scan(path)
	if err != nil {
		t.Fatalf("scan: %v", err)
	}
	if len(got) != 1 || got[0].Func != "MissingTenant" {
		t.Fatalf("expected only MissingTenant flagged, got %+v", got)
	}
}
