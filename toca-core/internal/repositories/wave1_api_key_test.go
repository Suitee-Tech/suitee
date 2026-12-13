package repositories

import (
	"encoding/json"
	"testing"
	"time"
)

func TestAPIKeyMetadata_PersistsKeyHash(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	meta := apiKeyMetadata{
		ID:        "key-1",
		TenantID:  "tenant-1",
		Name:      "CI Integration",
		KeyPrefix: "sk_live_abc",
		KeyHash:   "sha256_deadbeefcafe",
		Scopes:    []string{"properties:read"},
		IsActive:  true,
		LastUsed:  now,
	}

	raw, err := json.Marshal(meta)
	if err != nil {
		t.Fatalf("marshal apiKeyMetadata: %v", err)
	}

	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("unmarshal apiKeyMetadata: %v", err)
	}
	if decoded["key_hash"] != "sha256_deadbeefcafe" {
		t.Fatalf("key_hash missing or altered in DB metadata projection: %#v", decoded)
	}
}
