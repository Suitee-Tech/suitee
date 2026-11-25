package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// TestResolveSessionUUID_Cache verifica que a segunda chamada usa o cache
// e NÃO faz round-trip HTTP para a API OpenWA.
func TestResolveSessionUUID_Cache(t *testing.T) {
	callCount := atomic.Int32{}

	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			callCount.Add(1)
			name := r.URL.Query().Get("name")
			sessions := []map[string]string{{"id": "uuid-abc-123", "name": name}}
			raw, _ := json.Marshal(sessions)
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(raw)
		},
	})

	ctx := context.Background()

	// Primeira chamada — deve ir à API (callCount=1)
	uuid1, err := cl.resolveSessionUUID(ctx, "tenant-x")
	if err != nil {
		t.Fatalf("first resolveSessionUUID: %v", err)
	}
	if callCount.Load() != 1 {
		t.Errorf("expected 1 HTTP call, got %d", callCount.Load())
	}

	// Segunda chamada com mesmo sessionName — deve usar cache (callCount ainda 1)
	uuid2, err := cl.resolveSessionUUID(ctx, "tenant-x")
	if err != nil {
		t.Fatalf("second resolveSessionUUID: %v", err)
	}
	if callCount.Load() != 1 {
		t.Errorf("expected cache hit (1 HTTP call total), got %d", callCount.Load())
	}
	if uuid1 != uuid2 {
		t.Errorf("UUIDs differ: %q vs %q", uuid1, uuid2)
	}
}

// TestResolveSessionUUID_CacheExpiry verifica que após o TTL a cache é
// invalidada e a API é chamada novamente.
func TestResolveSessionUUID_CacheExpiry(t *testing.T) {
	callCount := atomic.Int32{}
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			callCount.Add(1)
			name := r.URL.Query().Get("name")
			sessions := []map[string]string{{"id": fmt.Sprintf("uuid-%d", callCount.Load()), "name": name}}
			raw, _ := json.Marshal(sessions)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(raw)
		},
	})

	ctx := context.Background()

	// Forçar entrada expirada manualmente no cache.
	cl.sessionUUIDCache.Store("tenant-y", cachedSessionUUID{
		uuid:      "old-uuid",
		expiresAt: time.Now().Add(-1 * time.Second), // já expirado
	})

	// A chamada deve perceber a expiração e ir à API
	uuid, err := cl.resolveSessionUUID(ctx, "tenant-y")
	if err != nil {
		t.Fatalf("resolveSessionUUID after expiry: %v", err)
	}
	if callCount.Load() != 1 {
		t.Errorf("expected 1 HTTP call after expiry, got %d", callCount.Load())
	}
	if uuid == "old-uuid" {
		t.Error("expected fresh UUID, got stale cached value")
	}
}

// TestDeleteSession_InvalidatesCache verifica que DeleteSession limpa o
// UUID cacheado para o sessionID deletado.
func TestDeleteSession_InvalidatesCache(t *testing.T) {
	mux := http.NewServeMux()

	// /api/sessions — lista para resolver UUID
	mux.HandleFunc("/api/sessions", func(w http.ResponseWriter, r *http.Request) {
		name := r.URL.Query().Get("name")
		sessions := []map[string]string{{"id": "uuid-to-delete", "name": name}}
		raw, _ := json.Marshal(sessions)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(raw)
	})

	// /api/sessions/uuid-to-delete — DELETE
	mux.HandleFunc("/api/sessions/uuid-to-delete", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusNoContent)
		}
	})

	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)

	cl, err := NewOpenWAClient(OpenWAConfig{
		APIKey:  "test-key",
		BaseURL: srv.URL,
		Timeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewOpenWAClient: %v", err)
	}

	ctx := context.Background()

	// Popular cache manualmente
	cl.sessionUUIDCache.Store("tenant-del", cachedSessionUUID{
		uuid:      "uuid-to-delete",
		expiresAt: time.Now().Add(5 * time.Minute),
	})

	// DeleteSession deve invalidar o cache
	if err := cl.DeleteSession(ctx, "tenant-del"); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}

	// Verificar que o cache foi removido
	if _, ok := cl.sessionUUIDCache.Load("tenant-del"); ok {
		t.Error("expected cache entry to be deleted after DeleteSession")
	}
}

// TestResolveSessionUUID_DifferentTenantsIndependent verifica isolamento
// de cache entre tenants distintos.
func TestResolveSessionUUID_DifferentTenantsIndependent(t *testing.T) {
	callCount := atomic.Int32{}
	_, cl := openwaTestServer(t, map[string]http.HandlerFunc{
		"/api/sessions": func(w http.ResponseWriter, r *http.Request) {
			callCount.Add(1)
			name := r.URL.Query().Get("name")
			sessions := []map[string]string{{"id": "uuid-" + name, "name": name}}
			raw, _ := json.Marshal(sessions)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write(raw)
		},
	})

	ctx := context.Background()

	// Dois tenants diferentes — 2 chamadas à API
	uuid1, _ := cl.resolveSessionUUID(ctx, "tenant-A")
	uuid2, _ := cl.resolveSessionUUID(ctx, "tenant-B")

	if callCount.Load() != 2 {
		t.Errorf("expected 2 HTTP calls for 2 tenants, got %d", callCount.Load())
	}
	if uuid1 == uuid2 {
		t.Errorf("UUIDs should differ for different tenants, both = %q", uuid1)
	}

	// Terceira chamada — ambos já em cache (nenhuma chamada nova)
	cl.resolveSessionUUID(ctx, "tenant-A") //nolint:errcheck
	cl.resolveSessionUUID(ctx, "tenant-B") //nolint:errcheck
	if callCount.Load() != 2 {
		t.Errorf("expected no extra HTTP calls (cache hit), got %d total", callCount.Load())
	}
}
