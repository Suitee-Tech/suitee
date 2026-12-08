package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestCollectReferencesSkipsCatalogTestsAndScripts(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{
		"pkg/auth",
		"toca-deal/routes",
		"scripts/helper",
		"toka/src/shared",
	} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}

	if err := os.WriteFile(filepath.Join(root, "pkg/auth/permission_catalog.go"), []byte(`package auth
var _ = []string{"deals:read", "finance:write"}
`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "toca-deal/routes/routes.go"), []byte(`package routes
const p = "deals:read"
`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "toca-deal/routes/routes_test.go"), []byte(`package routes
const p = "finance:write"
`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "scripts/helper/check.go"), []byte(`package main
const p = "contracts:delete"
`), 0o644); err != nil {
		t.Fatal(err)
	}

	refs, err := collectReferences(root)
	if err != nil {
		t.Fatalf("collectReferences: %v", err)
	}
	if _, ok := refs["deals:read"]; !ok {
		t.Fatalf("expected deals:read in production refs, got %v", refs)
	}
	if _, ok := refs["finance:write"]; ok {
		t.Fatalf("test-only permission must not count as enforced")
	}
	if _, ok := refs["contracts:delete"]; ok {
		t.Fatalf("script literal must not count as enforced")
	}
}
