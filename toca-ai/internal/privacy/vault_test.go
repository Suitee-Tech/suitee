package privacy

import (
	"context"
	"strings"
	"testing"
	"time"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
)

func TestIncrWithWindowScriptIsAtomicAndSelfHealing(t *testing.T) {
	if incrWithWindowScript == nil {
		t.Fatal("incrWithWindowScript must not be nil")
	}
	if !strings.Contains(incrWithWindowLua, `redis.call("INCR"`) ||
		!strings.Contains(incrWithWindowLua, `redis.call("PTTL"`) ||
		!strings.Contains(incrWithWindowLua, `redis.call("PEXPIRE"`) {
		t.Fatalf("expected atomic INCR/PTTL/PEXPIRE Lua script, got %q", incrWithWindowLua)
	}
}

type stubRateKV struct {
	count  int64
	lastW  time.Duration
	claims map[string]bool
}

func (s *stubRateKV) Get(context.Context, string) (string, error)   { return "", nil }
func (s *stubRateKV) Set(context.Context, string, string, time.Duration) error {
	return nil
}
func (s *stubRateKV) CASSet(context.Context, string, bool, string, string, time.Duration) (bool, error) {
	return true, nil
}
func (s *stubRateKV) SetNX(_ context.Context, key string, _ string, _ time.Duration) (bool, error) {
	if s.claims == nil {
		s.claims = make(map[string]bool)
	}
	if s.claims[key] {
		return false, nil
	}
	s.claims[key] = true
	return true, nil
}
func (s *stubRateKV) Del(context.Context, ...string) error                { return nil }
func (s *stubRateKV) ScanKeys(context.Context, string) ([]string, error)  { return nil, nil }
func (s *stubRateKV) IncrWithWindow(_ context.Context, _ string, window time.Duration) (int64, error) {
	s.count++
	s.lastW = window
	return s.count, nil
}

func TestRedisVaultStoreAllowRevealEnforcesLimit(t *testing.T) {
	kv := &stubRateKV{}
	store, err := newRedisVaultStoreWithKV(kv, make([]byte, pkgcrypto.KeySizeBytes), time.Minute)
	if err != nil {
		t.Fatalf("newRedisVaultStoreWithKV: %v", err)
	}
	ok1, err := store.AllowReveal(context.Background(), "tenant-1", "acc-1", 2, 5*time.Minute)
	if err != nil || !ok1 {
		t.Fatalf("first reveal should succeed, ok=%v err=%v", ok1, err)
	}
	ok2, err := store.AllowReveal(context.Background(), "tenant-1", "acc-1", 2, 5*time.Minute)
	if err != nil || !ok2 {
		t.Fatalf("second reveal should succeed, ok=%v err=%v", ok2, err)
	}
	ok3, err := store.AllowReveal(context.Background(), "tenant-1", "acc-1", 2, 5*time.Minute)
	if err != nil || ok3 {
		t.Fatalf("third reveal must be rate-limited, ok=%v err=%v", ok3, err)
	}
	if kv.lastW != 5*time.Minute {
		t.Fatalf("expected window 5m, got %v", kv.lastW)
	}
}
