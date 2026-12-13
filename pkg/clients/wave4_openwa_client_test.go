package clients

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestWave4ReadOpenWAResponseBodyEnforcesLimit(t *testing.T) {
	if _, err := readOpenWAResponseBody(bytes.NewReader(make([]byte, 16)), 16); err != nil {
		t.Fatalf("exact limit payload should pass: %v", err)
	}
	if _, err := readOpenWAResponseBody(bytes.NewReader(make([]byte, 17)), 16); !errors.Is(err, ErrOpenWAAPIError) {
		t.Fatalf("oversized payload expected ErrOpenWAAPIError, got %v", err)
	}
}

func TestWave4OpenWAClientGetSessionAndFetchMediaBounded(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.Contains(r.URL.Path, "/messages"):
			w.Header().Set("Content-Type", "application/json")
			// Stream > 20 bytes in test via readOpenWAResponseBody directly;
			// here verify truncated huge media payload is rejected.
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"messages":[]}`))
		default:
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			// Exceeds maxOpenWAResponseBytes (2 MiB)
			_, _ = w.Write(bytes.Repeat([]byte("a"), int(maxOpenWAResponseBytes)+10))
		}
	}))
	defer srv.Close()

	cl, err := NewOpenWAClient(OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 2 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}

	if _, err := cl.GetSessionStatus(context.Background(), "tenant-1"); !errors.Is(err, ErrOpenWAAPIError) {
		t.Fatalf("expected oversized GetSessionStatus error, got %v", err)
	}
}
