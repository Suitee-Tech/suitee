package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	AnalysisRequirementRequired = "required"
	AnalysisRequirementOptional = "optional"
)

type AnalysisCriterionRules map[string]string
type AnalysisRoleRules map[string]AnalysisCriterionRules
type AnalysisPolicyRules map[string]AnalysisRoleRules

type AnalysisPolicy struct {
	SchemaVersion            int                 `json:"schema_version"`
	Revision                 int64               `json:"revision"`
	SpouseInheritsPrincipal  bool                `json:"spouse_inherits_principal"`
	SpouseInheritsByDealType map[string]bool     `json:"spouse_inherits_by_deal_type,omitempty"`
	Rules                    AnalysisPolicyRules `json:"rules"`
	UpdatedAt                time.Time           `json:"updated_at"`
	UpdatedBy                string              `json:"updated_by,omitempty"`
	Source                   string              `json:"source"`
	ResolutionSource         string              `json:"-"`
}

type analysisPolicyCacheEntry struct {
	policy     AnalysisPolicy
	expiresAt  time.Time
	staleUntil time.Time
}

func DefaultAnalysisPolicy() AnalysisPolicy {
	return AnalysisPolicy{
		SchemaVersion:           1,
		Revision:                0,
		SpouseInheritsPrincipal: true,
		SpouseInheritsByDealType: map[string]bool{
			"SALE": true,
			"RENT": true,
		},
		Rules: AnalysisPolicyRules{
			"SALE": {
				"buyer":     {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
				"owner":     {"score": "optional", "cnd": "required", "legal_opinion": "required", "income": "optional"},
				"guarantor": {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
			},
			"RENT": {
				"tenant":    {"score": "required", "cnd": "optional", "legal_opinion": "required", "income": "required"},
				"guarantor": {"score": "required", "cnd": "optional", "legal_opinion": "required", "income": "required"},
				"owner":     {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
			},
		},
		Source: "platform_default",
	}
}

func (p AnalysisPolicy) Validate() error {
	if p.SchemaVersion != 1 {
		return fmt.Errorf("unsupported analysis policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return fmt.Errorf("analysis policy revision cannot be negative")
	}
	for dt, roleMap := range p.Rules {
		upper := strings.ToUpper(strings.TrimSpace(dt))
		if upper != "SALE" && upper != "RENT" {
			return fmt.Errorf("unsupported analysis policy deal_type %q", dt)
		}
		for role, critMap := range roleMap {
			for crit, val := range critMap {
				if val != AnalysisRequirementRequired && val != AnalysisRequirementOptional {
					return fmt.Errorf("unsupported analysis policy requirement %q for %s.%s.%s", val, dt, role, crit)
				}
			}
		}
	}
	return nil
}

func (c *AuthClient) GetAnalysisPolicy(ctx context.Context, tenantID string) (AnalysisPolicy, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return AnalysisPolicy{}, fmt.Errorf("tenant_id is required for analysis policy")
	}

	now := c.clock()()
	if cached, ok := c.cachedAnalysisPolicy(tenantID, now, false); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionCache
		return cached, nil
	}

	requestCtx, cancel := context.WithTimeout(ctx, c.fetchTimeout())
	defer cancel()
	path := fmt.Sprintf("/api/v1/auth/internal/tenants/%s/analysis-policy", url.PathEscape(tenantID))
	resp, err := c.BaseClient.Do(requestCtx, http.MethodGet, path, nil)
	if err != nil {
		return c.staleAnalysisPolicyOrError(tenantID, now, fmt.Errorf("load analysis policy: %w", err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return c.staleAnalysisPolicyOrError(tenantID, now, fmt.Errorf("auth service returned status %d for analysis policy", resp.StatusCode))
	}

	var response struct {
		Data AnalysisPolicy `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return c.staleAnalysisPolicyOrError(tenantID, now, fmt.Errorf("decode analysis policy: %w", err))
	}
	if err := response.Data.Validate(); err != nil {
		return c.staleAnalysisPolicyOrError(tenantID, now, fmt.Errorf("validate analysis policy: %w", err))
	}

	policy := cloneAnalysisPolicy(response.Data)
	policy.ResolutionSource = ApprovalPolicyResolutionRemote
	c.storeAnalysisPolicy(tenantID, policy, now)
	return policy, nil
}

func (c *AuthClient) cachedAnalysisPolicy(tenantID string, now time.Time, allowStale bool) (AnalysisPolicy, bool) {
	c.analysisCacheMu.RLock()
	entry, ok := c.analysisCache[tenantID]
	c.analysisCacheMu.RUnlock()
	if !ok {
		return AnalysisPolicy{}, false
	}
	deadline := entry.expiresAt
	if allowStale {
		deadline = entry.staleUntil
	}
	if !now.Before(deadline) {
		return AnalysisPolicy{}, false
	}
	return cloneAnalysisPolicy(entry.policy), true
}

func (c *AuthClient) staleAnalysisPolicyOrError(tenantID string, now time.Time, cause error) (AnalysisPolicy, error) {
	if cached, ok := c.cachedAnalysisPolicy(tenantID, now, true); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionStaleCache
		return cached, nil
	}
	return AnalysisPolicy{}, cause
}

func (c *AuthClient) storeAnalysisPolicy(tenantID string, policy AnalysisPolicy, now time.Time) {
	ttl := c.cacheTTL()
	c.analysisCacheMu.Lock()
	if c.analysisCache == nil {
		c.analysisCache = make(map[string]analysisPolicyCacheEntry)
	}
	c.analysisCache[tenantID] = analysisPolicyCacheEntry{
		policy:     cloneAnalysisPolicy(policy),
		expiresAt:  now.Add(ttl),
		staleUntil: now.Add(ttl + c.staleTTL()),
	}
	c.analysisCacheMu.Unlock()
}

func cloneAnalysisPolicy(src AnalysisPolicy) AnalysisPolicy {
	if src.SpouseInheritsByDealType != nil {
		inheritCopy := make(map[string]bool, len(src.SpouseInheritsByDealType))
		for k, v := range src.SpouseInheritsByDealType {
			inheritCopy[k] = v
		}
		src.SpouseInheritsByDealType = inheritCopy
	}
	if src.Rules == nil {
		return src
	}
	rulesCopy := make(AnalysisPolicyRules, len(src.Rules))
	for dt, roles := range src.Rules {
		roleCopy := make(AnalysisRoleRules, len(roles))
		for role, criteria := range roles {
			critCopy := make(AnalysisCriterionRules, len(criteria))
			for crit, val := range criteria {
				critCopy[crit] = val
			}
			roleCopy[role] = critCopy
		}
		rulesCopy[dt] = roleCopy
	}
	src.Rules = rulesCopy
	return src
}
