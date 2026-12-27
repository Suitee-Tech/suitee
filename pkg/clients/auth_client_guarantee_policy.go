package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type GuaranteeProviderBinding struct {
	Code      string `json:"code"`
	SecretRef string `json:"secret_ref,omitempty"`
}

// GuaranteePolicy mirrors toca-auth's tenant_settings.guarantee_policy contract.
type GuaranteePolicy struct {
	SchemaVersion                int                                 `json:"schema_version"`
	Revision                     int64                               `json:"revision"`
	EnabledTypes                 []string                            `json:"enabled_types"`
	DefaultIncomeMultiple        float64                             `json:"default_income_multiple"`
	OCRConfidenceThreshold       float64                             `json:"ocr_confidence_threshold"`
	DocMaxAgeDays                int                                 `json:"doc_max_age_days"`
	MatriculaMaxAgeDays          int                                 `json:"matricula_max_age_days"`
	RenewalAlertDays             []int                               `json:"renewal_alert_days"`
	BlockSignatureWithout        bool                                `json:"block_signature_without_guarantee"`
	RequireActiveForKeys         bool                                `json:"require_active_for_keys"`
	AllowPendingPostSignKeys     []string                            `json:"allow_pending_post_sign_types"`
	GuaranteedPayoutTriggerDays  int                                 `json:"guaranteed_payout_trigger_days"`
	IncludeCommissionInRoyalties bool                                `json:"include_commission_in_royalties"`
	ProviderBindings             map[string]GuaranteeProviderBinding `json:"provider_bindings,omitempty"`
	BureauBinding                GuaranteeProviderBinding            `json:"bureau_binding,omitempty"`
	UpdatedAt                    time.Time                           `json:"updated_at"`
	UpdatedBy                    string                              `json:"updated_by,omitempty"`
	Source                       string                              `json:"source"`
	ResolutionSource             string                              `json:"-"`
}

type guaranteePolicyCacheEntry struct {
	policy     GuaranteePolicy
	expiresAt  time.Time
	staleUntil time.Time
}

type guaranteePolicyFlight struct {
	done   chan struct{}
	policy GuaranteePolicy
	err    error
}

func (p GuaranteePolicy) Validate() error {
	if p.SchemaVersion != 1 {
		return fmt.Errorf("unsupported guarantee policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return fmt.Errorf("guarantee policy revision cannot be negative")
	}
	return nil
}

func (c *AuthClient) GetGuaranteePolicy(ctx context.Context, tenantID string) (GuaranteePolicy, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return GuaranteePolicy{}, fmt.Errorf("tenant_id is required for guarantee policy")
	}

	now := c.clock()()
	if cached, ok := c.cachedGuaranteePolicy(tenantID, now, false); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionCache
		return cached, nil
	}

	// Coalesce concurrent cold-cache fetches per tenant (zero external deps).
	c.guaranteeFlightMu.Lock()
	if c.guaranteeFlights == nil {
		c.guaranteeFlights = make(map[string]*guaranteePolicyFlight)
	}
	if existing, ok := c.guaranteeFlights[tenantID]; ok {
		c.guaranteeFlightMu.Unlock()
		select {
		case <-existing.done:
			if existing.err != nil {
				return GuaranteePolicy{}, existing.err
			}
			return cloneGuaranteePolicy(existing.policy), nil
		case <-ctx.Done():
			return GuaranteePolicy{}, ctx.Err()
		}
	}
	flight := &guaranteePolicyFlight{done: make(chan struct{})}
	c.guaranteeFlights[tenantID] = flight
	genAtStart := c.currentGuaranteeGen(tenantID)
	c.guaranteeFlightMu.Unlock()

	go func() {
		defer func() {
			c.guaranteeFlightMu.Lock()
			if c.guaranteeFlights[tenantID] == flight {
				delete(c.guaranteeFlights, tenantID)
			}
			c.guaranteeFlightMu.Unlock()
			close(flight.done)
		}()

		fetchCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), c.fetchTimeout())
		defer cancel()
		policy, err := c.fetchGuaranteePolicyRemote(fetchCtx, tenantID, c.clock()(), genAtStart)
		flight.policy = policy
		flight.err = err
	}()

	select {
	case <-flight.done:
		if flight.err != nil {
			return GuaranteePolicy{}, flight.err
		}
		return cloneGuaranteePolicy(flight.policy), nil
	case <-ctx.Done():
		return GuaranteePolicy{}, ctx.Err()
	}
}

func (c *AuthClient) fetchGuaranteePolicyRemote(ctx context.Context, tenantID string, now time.Time, genAtStart uint64) (GuaranteePolicy, error) {
	path := fmt.Sprintf("/api/v1/auth/internal/tenants/%s/guarantee-policy", url.PathEscape(tenantID))
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return c.staleGuaranteePolicyOrError(tenantID, now, fmt.Errorf("load guarantee policy: %w", err))
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		_ = resp.Body.Close()
	}()

	if resp.StatusCode != http.StatusOK {
		return c.staleGuaranteePolicyOrError(tenantID, now, fmt.Errorf("auth service returned status %d for guarantee policy", resp.StatusCode))
	}

	var response struct {
		Data GuaranteePolicy `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return c.staleGuaranteePolicyOrError(tenantID, now, fmt.Errorf("decode guarantee policy: %w", err))
	}
	if err := response.Data.Validate(); err != nil {
		return c.staleGuaranteePolicyOrError(tenantID, now, fmt.Errorf("validate guarantee policy: %w", err))
	}

	policy := cloneGuaranteePolicy(response.Data)
	policy.ResolutionSource = ApprovalPolicyResolutionRemote
	c.storeGuaranteePolicyIfCurrent(tenantID, policy, now, genAtStart)
	return policy, nil
}

func (c *AuthClient) cachedGuaranteePolicy(tenantID string, now time.Time, allowStale bool) (GuaranteePolicy, bool) {
	c.guaranteeCacheMu.RLock()
	entry, ok := c.guaranteeCache[tenantID]
	c.guaranteeCacheMu.RUnlock()
	if !ok {
		return GuaranteePolicy{}, false
	}
	deadline := entry.expiresAt
	if allowStale {
		deadline = entry.staleUntil
	}
	if !now.Before(deadline) {
		return GuaranteePolicy{}, false
	}
	return cloneGuaranteePolicy(entry.policy), true
}

func (c *AuthClient) staleGuaranteePolicyOrError(tenantID string, now time.Time, cause error) (GuaranteePolicy, error) {
	if cached, ok := c.cachedGuaranteePolicy(tenantID, now, true); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionStaleCache
		return cached, nil
	}
	return GuaranteePolicy{}, cause
}

func (c *AuthClient) currentGuaranteeGen(tenantID string) uint64 {
	c.guaranteeCacheMu.RLock()
	gen := c.guaranteeCacheGen[tenantID]
	c.guaranteeCacheMu.RUnlock()
	return gen
}

// InvalidateGuaranteePolicy drops the cached policy for a tenant immediately
// and bumps its generation so an in-flight pre-update read cannot repopulate
// stale data.
func (c *AuthClient) InvalidateGuaranteePolicy(tenantID string) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return
	}
	c.guaranteeCacheMu.Lock()
	delete(c.guaranteeCache, tenantID)
	if c.guaranteeCacheGen == nil {
		c.guaranteeCacheGen = make(map[string]uint64)
	}
	c.guaranteeCacheGen[tenantID]++
	c.guaranteeCacheMu.Unlock()
}

const maxGuaranteePolicyCacheEntries = 512

func (c *AuthClient) storeGuaranteePolicyIfCurrent(tenantID string, policy GuaranteePolicy, now time.Time, genAtStart uint64) {
	ttl := c.cacheTTL()
	c.guaranteeCacheMu.Lock()
	defer c.guaranteeCacheMu.Unlock()
	if c.guaranteeCacheGen[tenantID] != genAtStart {
		return
	}
	if c.guaranteeCache == nil {
		c.guaranteeCache = make(map[string]guaranteePolicyCacheEntry)
	}
	if len(c.guaranteeCache) >= maxGuaranteePolicyCacheEntries {
		for k, entry := range c.guaranteeCache {
			if !now.Before(entry.staleUntil) {
				delete(c.guaranteeCache, k)
			}
		}
		if len(c.guaranteeCache) >= maxGuaranteePolicyCacheEntries {
			for k := range c.guaranteeCache {
				delete(c.guaranteeCache, k)
				break
			}
		}
	}
	c.guaranteeCache[tenantID] = guaranteePolicyCacheEntry{
		policy:     cloneGuaranteePolicy(policy),
		expiresAt:  now.Add(ttl),
		staleUntil: now.Add(ttl + c.staleTTL()),
	}
}

func cloneGuaranteePolicy(src GuaranteePolicy) GuaranteePolicy {
	if src.EnabledTypes != nil {
		src.EnabledTypes = append([]string(nil), src.EnabledTypes...)
	}
	if src.RenewalAlertDays != nil {
		src.RenewalAlertDays = append([]int(nil), src.RenewalAlertDays...)
	}
	if src.AllowPendingPostSignKeys != nil {
		src.AllowPendingPostSignKeys = append([]string(nil), src.AllowPendingPostSignKeys...)
	}
	if src.ProviderBindings != nil {
		cp := make(map[string]GuaranteeProviderBinding, len(src.ProviderBindings))
		for k, v := range src.ProviderBindings {
			cp[k] = v
		}
		src.ProviderBindings = cp
	}
	return src
}
