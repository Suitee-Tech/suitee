package storage

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLocalStorage_RejectsPathTraversalAcrossAllOps(t *testing.T) {
	dir := t.TempDir()
	st, err := NewLocalStorage(dir, "http://localhost:8082/uploads")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	ctx := context.Background()

	if _, err := st.Upload(ctx, "toca-avatars", "../escape.txt", "text/plain", strings.NewReader("hi")); err == nil {
		t.Fatal("expected Upload to reject path traversal")
	}
	if _, _, _, err := st.Download(ctx, "toca-avatars", "../../etc/passwd"); err == nil {
		t.Fatal("expected Download to reject path traversal")
	}
	if err := st.Delete(ctx, "toca-avatars", "../escape.txt"); err == nil {
		t.Fatal("expected Delete to reject path traversal")
	}
	if _, err := st.Exists(ctx, "toca-avatars", "../escape.txt"); err == nil {
		t.Fatal("expected Exists to reject path traversal")
	}
}

func TestSupabaseStorage_ExistsDistinguishesNotFoundFrom5xx(t *testing.T) {
	status := http.StatusNotFound
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
	}))
	defer srv.Close()

	st, err := NewSupabaseStorage(SupabaseConfig{URL: srv.URL, ServiceRoleKey: "srv-key"})
	if err != nil {
		t.Fatalf("NewSupabaseStorage: %v", err)
	}
	ctx := context.Background()

	exists, err := st.Exists(ctx, "toca-documents", "missing.pdf")
	if err != nil || exists {
		t.Fatalf("404: got (%v, %v), want (false, nil)", exists, err)
	}

	status = http.StatusInternalServerError
	exists, err = st.Exists(ctx, "toca-documents", "missing.pdf")
	if err == nil || exists {
		t.Fatalf("500: got (%v, %v), want (false, non-nil err)", exists, err)
	}
}

func TestValidateSafeSVG_XMLAndFinancialProofsBucket(t *testing.T) {
	badSVGs := []string{
		`<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.test/x.css);</style></svg>`,
		`<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></body></foreignObject></svg>`,
		`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>`,
		`<svg xmlns="http://www.w3.org/2000/svg"><text>&amp;#x3c;script&amp;#x3e;alert(1)</text></svg>`,
		`<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/payload.svg#x"/></svg>`,
	}
	for i, raw := range badSVGs {
		if _, err := ValidateSafeSVG(strings.NewReader(raw)); err == nil {
			t.Fatalf("case %d: expected dangerous SVG to be rejected: %s", i, raw)
		}
	}

	cleanSVG := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" fill="#10b981"/></svg>`
	if _, _, err := ValidateWithMIME("toca-logos", "logo.svg", int64(len(cleanSVG)), []byte(cleanSVG)); err != nil {
		t.Fatalf("ValidateWithMIME clean svg failed: %v", err)
	}
	if _, err := ValidateSafeSVG(strings.NewReader(cleanSVG)); err != nil {
		t.Fatalf("ValidateSafeSVG clean svg failed: %v", err)
	}

	pdfHead := []byte("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n")
	if _, contentType, err := ValidateWithMIME("financial-proofs", "comprovante.pdf", int64(len(pdfHead)), pdfHead); err != nil || contentType != "application/pdf" {
		t.Fatalf("financial-proofs bucket validation: (%q, %v), want application/pdf", contentType, err)
	}
}

func TestS3Storage_MessageAttachmentsIsPrivate(t *testing.T) {
	if s3PublicBuckets["toca-message-attachments"] {
		t.Fatal("toca-message-attachments must not be public")
	}
	if !s3PrivateBuckets["toca-message-attachments"] {
		t.Fatal("toca-message-attachments must be in privateBuckets")
	}
}
