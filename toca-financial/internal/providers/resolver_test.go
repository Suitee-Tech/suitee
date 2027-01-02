package providers

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"
)

func TestConfigCircuitBreakerIsolatesConfigs(t *testing.T) {
	now := time.Now()
	cb := NewConfigCircuitBreaker(2, time.Minute, 30*time.Second)
	cb.now = func() time.Time { return now }

	cb.RecordInfraFailure("sandbox-cfg")
	cb.RecordInfraFailure("sandbox-cfg")
	if !errors.Is(cb.Allow("sandbox-cfg"), ErrCircuitOpen) {
		t.Fatalf("expected sandbox-cfg breaker to be open")
	}
	if err := cb.Allow("prod-cfg"); err != nil {
		t.Fatalf("expected prod-cfg to remain isolated and closed, got %v", err)
	}

	// Reset closes immediately (simulating credential update).
	cb.Reset("sandbox-cfg")
	if err := cb.Allow("sandbox-cfg"); err != nil {
		t.Fatalf("expected reset breaker to allow calls, got %v", err)
	}
}

type stubConfigSource struct {
	loads atomic.Int32
	fn    func(ctx context.Context, key string) (*ResolvedGateway, error)
}

func (s *stubConfigSource) LoadDefault(ctx context.Context, tenantID, env string) (*ResolvedGateway, error) {
	s.loads.Add(1)
	return s.fn(ctx, tenantID+":"+env)
}

func (s *stubConfigSource) LoadByID(ctx context.Context, tenantID, configID string) (*ResolvedGateway, error) {
	s.loads.Add(1)
	return s.fn(ctx, tenantID+":"+configID)
}

func (s *stubConfigSource) LoadByWebhookKeyHash(ctx context.Context, hash string) (*ResolvedGateway, error) {
	s.loads.Add(1)
	return s.fn(ctx, hash)
}

func TestGatewayResolverTombstoneAndNegativeCache(t *testing.T) {
	src := &stubConfigSource{}
	src.fn = func(_ context.Context, _ string) (*ResolvedGateway, error) {
		return nil, nil
	}
	res := NewGatewayResolver(src, ResolverOptions{TTL: time.Minute, NegTTL: 10 * time.Second, NegMaxEntries: 4})

	// Negative caching prevents repeated DB hits on invalid webhook_key floods.
	for i := 0; i < 5; i++ {
		if _, err := res.ResolveByWebhookKeyHash(context.Background(), "badhash"); !errors.Is(err, ErrGatewayNotConfigured) {
			t.Fatalf("expected ErrGatewayNotConfigured, got %v", err)
		}
	}
	if got := src.loads.Load(); got != 1 {
		t.Fatalf("expected 1 DB lookup due to negative cache, got %d", got)
	}

	// Tombstone blocks stale revision from overwriting invalidated cache.
	res.Invalidate("t1", "cfg1", 3)
	res.storeDefault("def:t1:production", &ResolvedGateway{ConfigID: "cfg1", TenantID: "t1", Environment: "production", Revision: 2})
	if hit := res.getCached(res.byDefault, "def:t1:production"); hit != nil {
		t.Fatalf("stale revision 2 must not be cached after tombstone revision 3")
	}
	res.storeDefault("def:t1:production", &ResolvedGateway{ConfigID: "cfg1", TenantID: "t1", Environment: "production", Revision: 3})
	if hit := res.getCached(res.byDefault, "def:t1:production"); hit == nil {
		t.Fatalf("expected revision 3 to be cached")
	}
}
