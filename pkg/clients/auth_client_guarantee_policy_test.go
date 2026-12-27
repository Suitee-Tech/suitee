package clients

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestAuthClient_GuaranteePolicyCoalescesConcurrentFetches(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(40 * time.Millisecond)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"schema_version":          1,
				"revision":                3,
				"require_active_for_keys": true,
			},
		})
	}))
	defer srv.Close()

	t.Setenv("INTERNAL_API_KEY", "test-key")
	c := NewAuthClient()
	c.BaseClient = NewBaseClient(srv.URL)

	var wg sync.WaitGroup
	errs := make([]error, 10)
	revs := make([]int64, 10)
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			p, err := c.GetGuaranteePolicy(context.Background(), "tenant-coalesce")
			errs[idx] = err
			revs[idx] = p.Revision
		}(i)
	}
	wg.Wait()

	if got := hits.Load(); got != 1 {
		t.Fatalf("expected 1 upstream call with coalescing, got %d", got)
	}
	for i := range errs {
		if errs[i] != nil {
			t.Fatalf("call %d failed: %v", i, errs[i])
		}
		if revs[i] != 3 {
			t.Fatalf("call %d revision = %d, want 3", i, revs[i])
		}
	}
}

func TestAuthClient_InvalidatePreventsStaleInflightStore(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := hits.Add(1)
		if n == 1 {
			close(started)
			<-release
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"schema_version": 1,
				"revision":       n,
			},
		})
	}))
	defer srv.Close()

	t.Setenv("INTERNAL_API_KEY", "test-key")
	c := NewAuthClient()
	c.BaseClient = NewBaseClient(srv.URL)

	doneFirst := make(chan error, 1)
	go func() {
		_, err := c.GetGuaranteePolicy(context.Background(), "tenant-race")
		doneFirst <- err
	}()

	select {
	case <-started:
	case err := <-doneFirst:
		t.Fatalf("first fetch returned before reaching upstream: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for upstream call")
	}
	c.InvalidateGuaranteePolicy("tenant-race")
	close(release)
	if err := <-doneFirst; err != nil {
		t.Fatalf("first fetch failed: %v", err)
	}

	// Cache must not hold revision 1 from the pre-invalidation fetch.
	p2, err := c.GetGuaranteePolicy(context.Background(), "tenant-race")
	if err != nil {
		t.Fatalf("second fetch failed: %v", err)
	}
	if p2.Revision != 2 {
		t.Fatalf("expected fresh revision 2 after invalidation, got %d", p2.Revision)
	}
}
