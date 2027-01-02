package providers

import (
	"sync"
	"testing"
	"time"
)

func TestConfigCircuitBreaker_HalfOpenAndProbeReclaim(t *testing.T) {
	now := time.Date(2026, 12, 30, 12, 0, 0, 0, time.UTC)
	cb := NewConfigCircuitBreaker(2, 60*time.Second, 30*time.Second)
	cb.now = func() time.Time { return now }

	// Two infra failures open the breaker for cfg-a only.
	cb.RecordInfraFailure("cfg-a")
	if cb.State("cfg-a") != CircuitClosed {
		t.Fatalf("expected closed after 1 failure, got %s", cb.State("cfg-a"))
	}
	cb.RecordInfraFailure("cfg-a")
	if cb.State("cfg-a") != CircuitOpen {
		t.Fatalf("expected open after 2 failures, got %s", cb.State("cfg-a"))
	}
	if err := cb.Allow("cfg-a"); err != ErrCircuitOpen {
		t.Fatalf("expected ErrCircuitOpen, got %v", err)
	}
	if err := cb.Allow("cfg-b"); err != nil {
		t.Fatalf("breaker must isolate configs; cfg-b got %v", err)
	}
	if until, ok := cb.OpenUntil("cfg-a"); !ok || !until.Equal(now.Add(30*time.Second)) {
		t.Fatalf("unexpected OpenUntil: %v ok=%v", until, ok)
	}

	// After openDuration, State() reports half_open and exactly one probe is allowed.
	now = now.Add(31 * time.Second)
	if cb.State("cfg-a") != CircuitHalfOpen {
		t.Fatalf("expected half_open after openDuration, got %s", cb.State("cfg-a"))
	}
	if err := cb.Allow("cfg-a"); err != nil {
		t.Fatalf("expected first probe allowed, got %v", err)
	}
	if err := cb.Allow("cfg-a"); err != ErrCircuitOpen {
		t.Fatalf("expected second concurrent probe rejected, got %v", err)
	}

	// After probeTimeout, a stuck probe can be reclaimed.
	now = now.Add(16 * time.Second)
	if err := cb.Allow("cfg-a"); err != nil {
		t.Fatalf("expected stuck half_open probe reclaimed after timeout, got %v", err)
	}

	// Generation guard prevents stale in-flight failure from reopening after Reset().
	staleGen := cb.Generation("cfg-a")
	cb.Reset("cfg-a")
	if cb.State("cfg-a") != CircuitClosed {
		t.Fatalf("expected closed after reset, got %s", cb.State("cfg-a"))
	}
	cb.RecordInfraFailureIfGeneration("cfg-a", staleGen)
	if cb.State("cfg-a") != CircuitClosed {
		t.Fatalf("stale generation failure must not affect breaker; got %s", cb.State("cfg-a"))
	}
}

func TestConfigCircuitBreaker_ConcurrentAccess(t *testing.T) {
	cb := NewConfigCircuitBreaker(3, time.Minute, time.Second)
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				_ = cb.Allow("cfg-race")
				gen := cb.Generation("cfg-race")
				if (id+j)%3 == 0 {
					cb.RecordInfraFailureIfGeneration("cfg-race", gen)
				} else {
					cb.RecordSuccess("cfg-race")
				}
				_ = cb.State("cfg-race")
				_, _ = cb.OpenUntil("cfg-race")
			}
		}(i)
	}
	wg.Wait()
}
