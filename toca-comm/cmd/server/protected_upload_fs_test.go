package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestProtectedUploadFSBlocksFinancialProofs(t *testing.T) {
	root := t.TempDir()
	proofPath := filepath.Join(root, "financial-proofs", "tenant-a", "proof.pdf")
	if err := os.MkdirAll(filepath.Dir(proofPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(proofPath, []byte("private"), 0o600); err != nil {
		t.Fatal(err)
	}

	fs := newProtectedUploadFS(root)
	if _, err := fs.Open("/financial-proofs/tenant-a/proof.pdf"); err == nil {
		t.Fatal("financial proofs must not be served by the public uploads filesystem")
	}
}

func TestProtectedUploadFSKeepsOtherUploadsAvailable(t *testing.T) {
	root := t.TempDir()
	assetPath := filepath.Join(root, "toca-documents", "tenant-a", "ticket-1", "attachment.png")
	if err := os.MkdirAll(filepath.Dir(assetPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(assetPath, []byte("public asset"), 0o600); err != nil {
		t.Fatal(err)
	}

	fs := newProtectedUploadFS(root)
	file, err := fs.Open("/toca-documents/tenant-a/ticket-1/attachment.png")
	if err != nil {
		t.Fatalf("other uploads should remain available: %v", err)
	}
	_ = file.Close()
}
