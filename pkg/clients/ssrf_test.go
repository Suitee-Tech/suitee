package clients

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestValidateExternalURL(t *testing.T) {
	blocked := []string{
		"",
		"file:///etc/passwd",
		"ftp://example.com/a.pdf",
		"http://user:pass@example.com/a.pdf",
		"http://localhost/doc.pdf",
		"http://sub.localhost/doc.pdf",
		"http://metadata.google.internal/computeMetadata/v1/",
		"http://printer.local/doc.pdf",
		"http://127.0.0.1/doc.pdf",
		"http://[::1]/doc.pdf",
		"http://169.254.169.254/latest/meta-data/",
		"http://[::ffff:169.254.169.254]/latest/meta-data/",
		"http://10.0.0.1/doc.pdf",
		"http://172.16.0.1/doc.pdf",
		"http://192.168.1.10/doc.pdf",
		"http://100.64.0.1/doc.pdf",
		"http://0.0.0.0/doc.pdf",
	}
	for _, raw := range blocked {
		if _, err := ValidateExternalURL(raw); !errors.Is(err, ErrSSRFBlocked) {
			t.Errorf("ValidateExternalURL(%q) = %v, want ErrSSRFBlocked", raw, err)
		}
	}

	if _, err := ValidateExternalURL("https://cdn.example.com/contracts/doc.pdf"); err != nil {
		t.Fatalf("unexpected error for public URL: %v", err)
	}
}

func TestNewSafeHTTPClientBlocksLoopbackAndMetadata(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	client := NewSafeHTTPClient(5 * time.Second)
	for _, target := range []string{srv.URL, "http://169.254.169.254/latest/meta-data/"} {
		resp, err := client.Get(target)
		if resp != nil {
			resp.Body.Close()
		}
		if !errors.Is(err, ErrSSRFBlocked) {
			t.Errorf("GET %q = %v, want ErrSSRFBlocked", target, err)
		}
	}
}

func TestReadBodyLimited(t *testing.T) {
	data, err := ReadBodyLimited(strings.NewReader("12345"), 5)
	if err != nil {
		t.Fatalf("exact limit failed: %v", err)
	}
	if string(data) != "12345" {
		t.Fatalf("got %q, want 12345", string(data))
	}

	if _, err := ReadBodyLimited(strings.NewReader("123456"), 5); !errors.Is(err, ErrResponseTooLarge) {
		t.Fatalf("over limit = %v, want ErrResponseTooLarge", err)
	}
}
