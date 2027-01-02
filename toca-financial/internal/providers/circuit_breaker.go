package providers

import (
	"errors"
	"sync"
	"time"
)

// ErrCircuitOpen is returned when a tenant gateway config's circuit breaker is open.
var ErrCircuitOpen = errors.New("payment gateway circuit breaker is open")

// CircuitState represents the breaker state for a single gateway_config_id.
type CircuitState int

const (
	CircuitClosed CircuitState = iota
	CircuitOpen
	CircuitHalfOpen
)

func (s CircuitState) String() string {
	switch s {
	case CircuitOpen:
		return "open"
	case CircuitHalfOpen:
		return "half_open"
	default:
		return "closed"
	}
}

type breakerEntry struct {
	failures       []time.Time
	openedAt       time.Time
	probeStartedAt time.Time
	halfOpen       bool
	state          CircuitState
	generation     uint64
}

// ConfigCircuitBreaker isolates failures strictly by gateway_config_id so a
// broken sandbox or revoked tenant key NEVER degrades another tenant or
// environment. Only infrastructure errors (5xx/timeout/network) trip the breaker;
// business 4xx responses must call RecordSuccess or be ignored by the caller.
type ConfigCircuitBreaker struct {
	mu           sync.Mutex
	entries      map[string]*breakerEntry
	threshold    int
	window       time.Duration
	openDuration time.Duration
	probeTimeout time.Duration
	now          func() time.Time
}

func NewConfigCircuitBreaker(threshold int, window, openDuration time.Duration) *ConfigCircuitBreaker {
	if threshold <= 0 {
		threshold = 5
	}
	if window <= 0 {
		window = 60 * time.Second
	}
	if openDuration <= 0 {
		openDuration = 30 * time.Second
	}
	return &ConfigCircuitBreaker{
		entries:      make(map[string]*breakerEntry),
		threshold:    threshold,
		window:       window,
		openDuration: openDuration,
		probeTimeout: 15 * time.Second,
		now:          time.Now,
	}
}

// Allow reports whether a request for configID may proceed.
func (cb *ConfigCircuitBreaker) Allow(configID string) error {
	if cb == nil || configID == "" {
		return nil
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	e, ok := cb.entries[configID]
	if !ok || e.state == CircuitClosed {
		return nil
	}
	now := cb.now()
	if e.state == CircuitOpen {
		if now.Sub(e.openedAt) >= cb.openDuration {
			e.generation++
			e.state = CircuitHalfOpen
			e.halfOpen = true
			e.probeStartedAt = now
			return nil
		}
		return ErrCircuitOpen
	}
	if e.halfOpen {
		// Reclaim stuck half-open probe after probeTimeout so the breaker can
		// never deadlock permanently if a caller died mid-flight.
		if !e.probeStartedAt.IsZero() && now.Sub(e.probeStartedAt) >= cb.probeTimeout {
			e.generation++
			e.probeStartedAt = now
			return nil
		}
		// One probe allowed at a time while half-open.
		return ErrCircuitOpen
	}
	e.halfOpen = true
	e.probeStartedAt = now
	return nil
}

// Generation returns the current breaker generation for configID so in-flight
// failures started before a Reset() do not immediately reopen the breaker.
func (cb *ConfigCircuitBreaker) Generation(configID string) uint64 {
	if cb == nil || configID == "" {
		return 1
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	if e, ok := cb.entries[configID]; ok {
		if e.generation == 0 {
			e.generation = 1
		}
		return e.generation
	}
	return 1
}

// RecordSuccess resets the breaker for configID to closed.
func (cb *ConfigCircuitBreaker) RecordSuccess(configID string) {
	if cb == nil || configID == "" {
		return
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	if e, ok := cb.entries[configID]; ok {
		e.generation++
		e.failures = nil
		e.state = CircuitClosed
		e.halfOpen = false
		e.openedAt = time.Time{}
		e.probeStartedAt = time.Time{}
		return
	}
}

// RecordInfraFailure registers an infrastructure failure (5xx, timeout, DNS/TLS).
// Do NOT pass business 4xx errors here.
func (cb *ConfigCircuitBreaker) RecordInfraFailure(configID string) {
	cb.RecordInfraFailureIfGeneration(configID, 0)
}

// RecordInfraFailureIfGeneration ignores failures from before the last Reset/Success
// when expectedGen > 0 (passing 0 records unconditionally).
func (cb *ConfigCircuitBreaker) RecordInfraFailureIfGeneration(configID string, expectedGen uint64) {
	if cb == nil || configID == "" {
		return
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	now := cb.now()
	e, ok := cb.entries[configID]
	if !ok {
		e = &breakerEntry{generation: 1}
		cb.entries[configID] = e
	}
	if expectedGen > 0 && e.generation != expectedGen {
		return
	}
	if e.state == CircuitHalfOpen {
		e.state = CircuitOpen
		e.openedAt = now
		e.halfOpen = false
		e.probeStartedAt = time.Time{}
		return
	}
	cutoff := now.Add(-cb.window)
	pruned := e.failures[:0]
	for _, ts := range e.failures {
		if ts.After(cutoff) {
			pruned = append(pruned, ts)
		}
	}
	pruned = append(pruned, now)
	e.failures = pruned
	if len(e.failures) >= cb.threshold {
		e.state = CircuitOpen
		e.openedAt = now
		e.halfOpen = false
		e.probeStartedAt = time.Time{}
	}
}

// Reset explicitly closes the breaker (called after credentials update or activation).
func (cb *ConfigCircuitBreaker) Reset(configID string) {
	cb.RecordSuccess(configID)
}

// State returns the effective breaker state for observability.
func (cb *ConfigCircuitBreaker) State(configID string) CircuitState {
	if cb == nil || configID == "" {
		return CircuitClosed
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	e, ok := cb.entries[configID]
	if !ok {
		return CircuitClosed
	}
	if e.state == CircuitOpen && cb.now().Sub(e.openedAt) >= cb.openDuration {
		return CircuitHalfOpen
	}
	return e.state
}

// OpenUntil returns when an open breaker will next allow a half-open probe.
func (cb *ConfigCircuitBreaker) OpenUntil(configID string) (time.Time, bool) {
	if cb == nil || configID == "" {
		return time.Time{}, false
	}
	cb.mu.Lock()
	defer cb.mu.Unlock()
	e, ok := cb.entries[configID]
	if !ok || e.state != CircuitOpen {
		return time.Time{}, false
	}
	until := e.openedAt.Add(cb.openDuration)
	if !until.After(cb.now()) {
		return time.Time{}, false
	}
	return until, true
}
