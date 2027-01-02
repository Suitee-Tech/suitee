package providers

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

// ErrGatewayNotConfigured is returned when a tenant has no active default
// gateway for the requested environment (fail-closed -> HTTP 409).
var ErrGatewayNotConfigured = errors.New("payment gateway not configured for tenant")

// ResolvedGateway binds a decrypted, ready-to-use PaymentGateway adapter to
// its owning tenant config metadata.
type ResolvedGateway struct {
	ConfigID                string
	TenantID                string
	Provider                string
	Environment             string
	Status                  string
	Revision                int
	WebhookSecret           string
	WebhookHeader           string
	WebhookSigEncoding      string
	WebhookSigAlgo          string
	AllowedIPs              []string
	EnabledMethods          []string
	GatewayFeeBearer        string
	SettlementReleasePolicy string
	AutoCancelOnManualPay   bool
	AutoCancelOnEdit        bool
	SuccessURL              string
	CancelURL               string
	WebhookKey              string
	Gateway                 PaymentGateway
}

// GatewayConfigSource loads resolved tenant gateway definitions from Postgres.
type GatewayConfigSource interface {
	LoadDefault(ctx context.Context, tenantID, environment string) (*ResolvedGateway, error)
	LoadByID(ctx context.Context, tenantID, configID string) (*ResolvedGateway, error)
	LoadByWebhookKeyHash(ctx context.Context, keyHash string) (*ResolvedGateway, error)
}

type cachedGateway struct {
	val       *ResolvedGateway
	revision  int
	expiresAt time.Time
}

type negativeEntry struct {
	key       string
	expiresAt time.Time
}

// GatewayResolver resolves tenant-scoped PaymentGateway instances with:
//   - Bounded TTL caching (jitter-friendly, default 25s)
//   - Singleflight executed under context.WithoutCancel (prevents ctx poisoning)
//   - Monotonic revision guard + invalidation tombstones (prevents load-then-invalidate races)
//   - Bounded negative cache (max 2048 entries, 10s TTL) to shield ServicePool
//   - Per-config ConfigCircuitBreaker reset on invalidation
type GatewayResolver struct {
	source           GatewayConfigSource
	breaker          *ConfigCircuitBreaker
	ttl              time.Duration
	negTTL           time.Duration
	negMax           int
	allowEnvFallback bool
	envFallback      PaymentGateway
	now              func() time.Time

	sf singleflight.Group

	mu           sync.RWMutex
	byDefault    map[string]cachedGateway
	byID         map[string]cachedGateway
	byWHHash     map[string]cachedGateway
	tombstones   map[string]int
	negKeys      map[string]time.Time
	negRing      []negativeEntry
	negRingStart int
}

type ResolverOptions struct {
	TTL              time.Duration
	NegTTL           time.Duration
	NegMaxEntries    int
	AllowEnvFallback bool
	EnvFallback      PaymentGateway
	Breaker          *ConfigCircuitBreaker
}

func NewGatewayResolver(source GatewayConfigSource, opts ResolverOptions) *GatewayResolver {
	ttl := opts.TTL
	if ttl <= 0 {
		ttl = 25 * time.Second
	}
	negTTL := opts.NegTTL
	if negTTL <= 0 {
		negTTL = 10 * time.Second
	}
	negMax := opts.NegMaxEntries
	if negMax <= 0 {
		negMax = 2048
	}
	br := opts.Breaker
	if br == nil {
		br = NewConfigCircuitBreaker(5, 60*time.Second, 30*time.Second)
	}
	return &GatewayResolver{
		source:           source,
		breaker:          br,
		ttl:              ttl,
		negTTL:           negTTL,
		negMax:           negMax,
		allowEnvFallback: opts.AllowEnvFallback,
		envFallback:      opts.EnvFallback,
		now:              time.Now,
		byDefault:        make(map[string]cachedGateway),
		byID:             make(map[string]cachedGateway),
		byWHHash:         make(map[string]cachedGateway),
		tombstones:       make(map[string]int),
		negKeys:          make(map[string]time.Time),
	}
}

func (r *GatewayResolver) Breaker() *ConfigCircuitBreaker { return r.breaker }

func (r *GatewayResolver) ResolveDefault(ctx context.Context, tenantID, environment string) (*ResolvedGateway, error) {
	if r == nil || r.source == nil {
		return r.fallbackOrError(tenantID, environment)
	}
	key := "def:" + tenantID + ":" + environment
	if hit := r.getCached(r.byDefault, key); hit != nil {
		return hit, nil
	}
	if r.isNegative(key) {
		return r.fallbackOrError(tenantID, environment)
	}
	val, err, _ := r.sf.Do(key, func() (any, error) {
		loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		gw, loadErr := r.source.LoadDefault(loadCtx, tenantID, environment)
		if loadErr != nil {
			return nil, loadErr
		}
		if gw == nil {
			r.markNegative(key)
			return nil, ErrGatewayNotConfigured
		}
		r.storeDefault(key, gw)
		return gw, nil
	})
	if err != nil {
		if errors.Is(err, ErrGatewayNotConfigured) {
			return r.fallbackOrError(tenantID, environment)
		}
		return nil, err
	}
	return val.(*ResolvedGateway), nil
}

// ResolveByID loads a specific gateway config (including webhook_only configs)
// so CancelPaymentLink always targets the gateway that actually emitted the charge.
func (r *GatewayResolver) ResolveByID(ctx context.Context, tenantID, configID string) (*ResolvedGateway, error) {
	if r == nil || r.source == nil || configID == "" {
		return nil, ErrGatewayNotConfigured
	}
	key := "id:" + tenantID + ":" + configID
	if hit := r.getCached(r.byID, key); hit != nil {
		return hit, nil
	}
	val, err, _ := r.sf.Do(key, func() (any, error) {
		loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		gw, loadErr := r.source.LoadByID(loadCtx, tenantID, configID)
		if loadErr != nil {
			return nil, loadErr
		}
		if gw == nil {
			return nil, ErrGatewayNotConfigured
		}
		r.storeByID(key, gw)
		return gw, nil
	})
	if err != nil {
		return nil, err
	}
	return val.(*ResolvedGateway), nil
}

// ResolveByWebhookKeyHash resolves a public webhook delivery by SHA-256 hash
// of the opaque webhook key. Uses bounded negative caching against floods.
func (r *GatewayResolver) ResolveByWebhookKeyHash(ctx context.Context, keyHash string) (*ResolvedGateway, error) {
	if r == nil || r.source == nil || keyHash == "" {
		return nil, ErrGatewayNotConfigured
	}
	key := "wh:" + keyHash
	if hit := r.getCached(r.byWHHash, key); hit != nil {
		return hit, nil
	}
	if r.isNegative(key) {
		return nil, ErrGatewayNotConfigured
	}
	val, err, _ := r.sf.Do(key, func() (any, error) {
		loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		gw, loadErr := r.source.LoadByWebhookKeyHash(loadCtx, keyHash)
		if loadErr != nil {
			return nil, loadErr
		}
		if gw == nil {
			r.markNegative(key)
			return nil, ErrGatewayNotConfigured
		}
		r.storeByWH(key, gw)
		return gw, nil
	})
	if err != nil {
		return nil, err
	}
	return val.(*ResolvedGateway), nil
}

// Invalidate drops cached entries for tenantID/configID, records a monotonic
// revision tombstone (blocking stale in-flight loads), clears negative entries,
// and resets the circuit breaker for configID.
func (r *GatewayResolver) Invalidate(tenantID, configID string, newRevision int) {
	if r == nil {
		return
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if configID != "" {
		if prev := r.tombstones[configID]; newRevision > prev {
			r.tombstones[configID] = newRevision
		}
	}
	for k, v := range r.byDefault {
		if v.val != nil && v.val.TenantID == tenantID {
			delete(r.byDefault, k)
		}
	}
	for k, v := range r.byID {
		if v.val != nil && (v.val.TenantID == tenantID || (configID != "" && v.val.ConfigID == configID)) {
			delete(r.byID, k)
		}
	}
	for k, v := range r.byWHHash {
		if v.val != nil && (v.val.TenantID == tenantID || (configID != "" && v.val.ConfigID == configID)) {
			delete(r.byWHHash, k)
		}
	}
	// Clear negative cache entries for this tenant so newly activated keys work immediately.
	clear(r.negKeys)
	r.negRing = nil
	r.negRingStart = 0

	if configID != "" && r.breaker != nil {
		r.breaker.Reset(configID)
	}
}

func (r *GatewayResolver) fallbackOrError(tenantID, environment string) (*ResolvedGateway, error) {
	if r.allowEnvFallback && r.envFallback != nil {
		return &ResolvedGateway{
			TenantID:    tenantID,
			Provider:    r.envFallback.ProviderName(),
			Environment: environment,
			Status:      "active",
			Gateway:     r.envFallback,
		}, nil
	}
	return nil, fmt.Errorf("%w (tenant=%s env=%s)", ErrGatewayNotConfigured, tenantID, environment)
}

func (r *GatewayResolver) getCached(m map[string]cachedGateway, key string) *ResolvedGateway {
	r.mu.RLock()
	entry, ok := m[key]
	r.mu.RUnlock()
	if !ok || r.now().After(entry.expiresAt) {
		return nil
	}
	return entry.val
}

func (r *GatewayResolver) storeDefault(key string, gw *ResolvedGateway) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if minRev, ok := r.tombstones[gw.ConfigID]; ok && gw.Revision < minRev {
		return
	}
	if cur, ok := r.byDefault[key]; ok && cur.val != nil && cur.val.ConfigID == gw.ConfigID && gw.Revision < cur.revision {
		return
	}
	exp := r.now().Add(r.ttl)
	r.byDefault[key] = cachedGateway{val: gw, revision: gw.Revision, expiresAt: exp}
	r.byID["id:"+gw.TenantID+":"+gw.ConfigID] = cachedGateway{val: gw, revision: gw.Revision, expiresAt: exp}
	delete(r.negKeys, key)
}

func (r *GatewayResolver) storeByID(key string, gw *ResolvedGateway) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if minRev, ok := r.tombstones[gw.ConfigID]; ok && gw.Revision < minRev {
		return
	}
	if cur, ok := r.byID[key]; ok && cur.val != nil && gw.Revision < cur.revision {
		return
	}
	r.byID[key] = cachedGateway{val: gw, revision: gw.Revision, expiresAt: r.now().Add(r.ttl)}
}

func (r *GatewayResolver) storeByWH(key string, gw *ResolvedGateway) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if minRev, ok := r.tombstones[gw.ConfigID]; ok && gw.Revision < minRev {
		return
	}
	if cur, ok := r.byWHHash[key]; ok && cur.val != nil && cur.val.ConfigID == gw.ConfigID && gw.Revision < cur.revision {
		return
	}
	r.byWHHash[key] = cachedGateway{val: gw, revision: gw.Revision, expiresAt: r.now().Add(r.ttl)}
	delete(r.negKeys, key)
}

func (r *GatewayResolver) isNegative(key string) bool {
	r.mu.RLock()
	exp, ok := r.negKeys[key]
	r.mu.RUnlock()
	return ok && r.now().Before(exp)
}

func (r *GatewayResolver) markNegative(key string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	exp := r.now().Add(r.negTTL)
	r.negKeys[key] = exp
	r.negRing = append(r.negRing, negativeEntry{key: key, expiresAt: exp})
	for len(r.negKeys) > r.negMax && r.negRingStart < len(r.negRing) {
		oldest := r.negRing[r.negRingStart]
		r.negRingStart++
		if cur, ok := r.negKeys[oldest.key]; ok && cur.Equal(oldest.expiresAt) {
			delete(r.negKeys, oldest.key)
		}
	}
	if r.negRingStart > r.negMax {
		r.negRing = append([]negativeEntry(nil), r.negRing[r.negRingStart:]...)
		r.negRingStart = 0
	}
}
