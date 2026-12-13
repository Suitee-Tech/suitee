package clients

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestBaseClient_RespectsContextCancelDuringRetryBackoff(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "test-key")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer srv.Close()

	client := NewBaseClient(srv.URL)
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()

	start := time.Now()
	_, err := client.Do(ctx, http.MethodGet, "/test", nil)
	if err == nil {
		t.Fatal("expected error when context expires")
	}
	if time.Since(start) > 500*time.Millisecond {
		t.Fatalf("retry backoff ignored ctx cancellation, elapsed=%v", time.Since(start))
	}
}

func TestOpenWAClient_RegisterWebhookPropagatesUpstreamFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/api/sessions":
			_, _ = w.Write([]byte(`[{"id":"uuid-1","name":"sess-1","status":"CONNECTED"}]`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/sessions/uuid-1/webhooks":
			_, _ = w.Write([]byte(`[]`))
		default:
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":"openwa unreachable"}`))
		}
	}))
	defer srv.Close()

	cli, err := NewOpenWAClient(OpenWAConfig{
		APIKey:  "k",
		BaseURL: srv.URL,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}
	if _, err := cli.RegisterWebhook(context.Background(), "sess-1", "http://comm/webhook", "sec", []string{"message.received"}); err == nil {
		t.Fatal("expected RegisterWebhook to return error on HTTP 502")
	} else if !strings.Contains(err.Error(), "502") {
		t.Fatalf("unexpected error string: %v", err)
	}
}
