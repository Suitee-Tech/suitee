package storage

import (
	"testing"
)

func TestValidatePortalChecklistMetadata(t *testing.T) {
	if err := ValidatePortalChecklistMetadata("toca-documents", "rg.pdf", "application/pdf", 1024); err != nil {
		t.Fatalf("expected valid pdf metadata, got %v", err)
	}
	if err := ValidatePortalChecklistMetadata("toca-documents", "foto.jpg", "image/jpeg", 2048); err != nil {
		t.Fatalf("expected valid jpg metadata, got %v", err)
	}
	if err := ValidatePortalChecklistMetadata("toca-documents", "payload.html", "text/html", 100); err == nil {
		t.Fatal("expected html extension/MIME rejection")
	}
	if err := ValidatePortalChecklistMetadata("toca-documents", "fake.pdf", "image/png", 100); err == nil {
		t.Fatal("expected mismatch rejection between .pdf extension and image/png MIME")
	}
	if err := ValidatePortalChecklistMetadata("toca-documents", "vector.svg", "image/svg+xml", 100); err == nil {
		t.Fatal("expected svg rejection in toca-documents bucket")
	}
}

func TestRejectDangerousPayload(t *testing.T) {
	if err := RejectDangerousPayload("doc.pdf", []byte("<html><script>alert(1)</script></html>")); err == nil {
		t.Fatal("expected HTML payload disguised as .pdf to be rejected")
	}
	if err := RejectDangerousPayload("img.png", []byte("<svg onload='alert(1)'></svg>")); err == nil {
		t.Fatal("expected SVG payload disguised as .png to be rejected")
	}
	if err := RejectDangerousPayload("doc.pdf", []byte("%PDF-1.4\n%")); err != nil {
		t.Fatalf("expected valid PDF header to pass, got %v", err)
	}
}
