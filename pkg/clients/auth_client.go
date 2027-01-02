package clients

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type AuthClient struct {
	BaseClient *BaseClient

	approvalCacheMu      sync.RWMutex
	approvalCache        map[string]approvalPolicyCacheEntry
	approvalCacheTTL     time.Duration
	approvalStaleTTL     time.Duration
	approvalFetchTimeout time.Duration
	analysisCacheMu      sync.RWMutex
	analysisCache        map[string]analysisPolicyCacheEntry
	guaranteeCacheMu     sync.RWMutex
	guaranteeCache       map[string]guaranteePolicyCacheEntry
	guaranteeCacheGen    map[string]uint64
	guaranteeFlightMu    sync.Mutex
	guaranteeFlights     map[string]*guaranteePolicyFlight
	now                  func() time.Time
}

func NewAuthClient() *AuthClient {
	return &AuthClient{
		BaseClient:           NewBaseClient(os.Getenv("AUTH_SERVICE_URL")),
		approvalCache:        make(map[string]approvalPolicyCacheEntry),
		analysisCache:        make(map[string]analysisPolicyCacheEntry),
		guaranteeCache:       make(map[string]guaranteePolicyCacheEntry),
		guaranteeCacheGen:    make(map[string]uint64),
		guaranteeFlights:     make(map[string]*guaranteePolicyFlight),
		approvalCacheTTL:     durationSecondsFromEnv("APPROVAL_POLICY_CACHE_TTL_SECONDS", 5*time.Minute),
		approvalStaleTTL:     durationSecondsFromEnv("APPROVAL_POLICY_STALE_TTL_SECONDS", time.Hour),
		approvalFetchTimeout: durationMillisecondsFromEnv("APPROVAL_POLICY_FETCH_TIMEOUT_MS", 800*time.Millisecond),
		now:                  time.Now,
	}
}

const (
	ApprovalPolicyResolutionRemote     = "remote"
	ApprovalPolicyResolutionCache      = "cache"
	ApprovalPolicyResolutionStaleCache = "stale_cache"
)

type ApprovalPolicy struct {
	SchemaVersion      int       `json:"schema_version"`
	Revision           int64     `json:"revision"`
	Enabled            bool      `json:"enabled"`
	ThresholdBRL       float64   `json:"threshold_brl"`
	TargetStatuses     []string  `json:"target_statuses"`
	RequiredPermission string    `json:"required_permission"`
	UpdatedAt          time.Time `json:"updated_at"`
	UpdatedBy          string    `json:"updated_by,omitempty"`
	Source             string    `json:"source"`
	ResolutionSource   string    `json:"-"`
}

type approvalPolicyCacheEntry struct {
	policy     ApprovalPolicy
	expiresAt  time.Time
	staleUntil time.Time
}

func (p ApprovalPolicy) Validate() error {
	if p.SchemaVersion != 1 {
		return fmt.Errorf("unsupported approval policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return fmt.Errorf("approval policy revision cannot be negative")
	}
	if math.IsNaN(p.ThresholdBRL) || math.IsInf(p.ThresholdBRL, 0) || p.ThresholdBRL < 0 || p.ThresholdBRL > 1_000_000_000_000 {
		return fmt.Errorf("invalid approval policy threshold_brl %.2f", p.ThresholdBRL)
	}
	if p.Enabled && p.ThresholdBRL <= 0 {
		return fmt.Errorf("enabled approval policy requires positive threshold_brl")
	}
	if p.RequiredPermission != "deals:approve" {
		return fmt.Errorf("unsupported approval policy permission %q", p.RequiredPermission)
	}
	if !slices.Equal(p.TargetStatuses, []string{"ANALYSIS", "CONTRACT"}) {
		return fmt.Errorf("unsupported approval policy target_statuses %v", p.TargetStatuses)
	}
	return nil
}

// GetApprovalPolicy resolves the tenant policy through toca-auth. A fresh
// cache hit avoids the network; a bounded stale value is returned when auth
// is temporarily unavailable. Once staleUntil passes, the error is surfaced
// so toca-deal can apply its documented environment/default fallback.
func (c *AuthClient) GetApprovalPolicy(ctx context.Context, tenantID string) (ApprovalPolicy, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return ApprovalPolicy{}, fmt.Errorf("tenant_id is required for approval policy")
	}

	now := c.clock()()
	if cached, ok := c.cachedApprovalPolicy(tenantID, now, false); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionCache
		return cached, nil
	}

	requestCtx, cancel := context.WithTimeout(ctx, c.fetchTimeout())
	defer cancel()
	path := fmt.Sprintf("/api/v1/auth/internal/tenants/%s/approval-policy", url.PathEscape(tenantID))
	resp, err := c.BaseClient.Do(requestCtx, http.MethodGet, path, nil)
	if err != nil {
		return c.staleApprovalPolicyOrError(tenantID, now, fmt.Errorf("load approval policy: %w", err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return c.staleApprovalPolicyOrError(tenantID, now, fmt.Errorf("auth service returned status %d for approval policy", resp.StatusCode))
	}

	var response struct {
		Data ApprovalPolicy `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return c.staleApprovalPolicyOrError(tenantID, now, fmt.Errorf("decode approval policy: %w", err))
	}
	if err := response.Data.Validate(); err != nil {
		return c.staleApprovalPolicyOrError(tenantID, now, fmt.Errorf("validate approval policy: %w", err))
	}

	policy := cloneApprovalPolicy(response.Data)
	policy.ResolutionSource = ApprovalPolicyResolutionRemote
	c.storeApprovalPolicy(tenantID, policy, now)
	return policy, nil
}

func (c *AuthClient) cachedApprovalPolicy(tenantID string, now time.Time, allowStale bool) (ApprovalPolicy, bool) {
	c.approvalCacheMu.RLock()
	entry, ok := c.approvalCache[tenantID]
	c.approvalCacheMu.RUnlock()
	if !ok {
		return ApprovalPolicy{}, false
	}
	deadline := entry.expiresAt
	if allowStale {
		deadline = entry.staleUntil
	}
	if !now.Before(deadline) {
		return ApprovalPolicy{}, false
	}
	return cloneApprovalPolicy(entry.policy), true
}

func (c *AuthClient) staleApprovalPolicyOrError(tenantID string, now time.Time, cause error) (ApprovalPolicy, error) {
	if cached, ok := c.cachedApprovalPolicy(tenantID, now, true); ok {
		cached.ResolutionSource = ApprovalPolicyResolutionStaleCache
		return cached, nil
	}
	return ApprovalPolicy{}, cause
}

func (c *AuthClient) storeApprovalPolicy(tenantID string, policy ApprovalPolicy, now time.Time) {
	ttl := c.cacheTTL()
	c.approvalCacheMu.Lock()
	if c.approvalCache == nil {
		c.approvalCache = make(map[string]approvalPolicyCacheEntry)
	}
	c.approvalCache[tenantID] = approvalPolicyCacheEntry{
		policy:     cloneApprovalPolicy(policy),
		expiresAt:  now.Add(ttl),
		staleUntil: now.Add(ttl + c.staleTTL()),
	}
	c.approvalCacheMu.Unlock()
}

func cloneApprovalPolicy(policy ApprovalPolicy) ApprovalPolicy {
	policy.TargetStatuses = slices.Clone(policy.TargetStatuses)
	return policy
}

func (c *AuthClient) clock() func() time.Time {
	if c.now != nil {
		return c.now
	}
	return time.Now
}

func (c *AuthClient) cacheTTL() time.Duration {
	if c.approvalCacheTTL > 0 {
		return c.approvalCacheTTL
	}
	return 5 * time.Minute
}

func (c *AuthClient) staleTTL() time.Duration {
	if c.approvalStaleTTL > 0 {
		return c.approvalStaleTTL
	}
	return time.Hour
}

func (c *AuthClient) fetchTimeout() time.Duration {
	if c.approvalFetchTimeout > 0 {
		return c.approvalFetchTimeout
	}
	return 800 * time.Millisecond
}

func durationSecondsFromEnv(key string, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(key))
	seconds, err := strconv.Atoi(raw)
	if raw == "" || err != nil || seconds <= 0 {
		return fallback
	}
	return time.Duration(seconds) * time.Second
}

func durationMillisecondsFromEnv(key string, fallback time.Duration) time.Duration {
	raw := strings.TrimSpace(os.Getenv(key))
	millis, err := strconv.Atoi(raw)
	if raw == "" || err != nil || millis <= 0 {
		return fallback
	}
	return time.Duration(millis) * time.Millisecond
}

type CompanyAddressDTO struct {
	Street     string `json:"street"`
	Number     string `json:"number"`
	Complement string `json:"complement,omitempty"`
	District   string `json:"district"`
	City       string `json:"city"`
	State      string `json:"state"`
	ZipCode    string `json:"zip_code"`
}

type CompanyDTO struct {
	ID               string            `json:"id"`
	Name             string            `json:"name"`
	LegalName        string            `json:"legal_name"`
	TaxID            string            `json:"tax_id"`
	ResponsibleCPF   string            `json:"responsible_cpf,omitempty"`
	MunicipalityCode string            `json:"municipality_code,omitempty"`
	Email            string            `json:"email"`
	Phone            string            `json:"phone"`
	Address          CompanyAddressDTO `json:"address"`
	Type             string            `json:"type"`
	IsActive         bool              `json:"is_active"`
	OwnerID          string            `json:"owner_id"`
}

// GetCompanyInternal lê os dados cadastrais da empresa via rota interna de
// toca-auth (utilizada na composição do registro R01 da DIMOB).
func (c *AuthClient) GetCompanyInternal(ctx context.Context, tenantID, companyID string) (*CompanyDTO, error) {
	if strings.TrimSpace(companyID) == "" {
		companyID = tenantID
	}
	path := fmt.Sprintf("/api/v1/auth/internal/companies/%s?tenant_id=%s", url.PathEscape(companyID), url.QueryEscape(tenantID))
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodGet, path, nil, tenantID)
	if err != nil {
		return nil, err
	}
	defer drainAndClose(resp.Body)

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data struct {
			ID      string      `json:"id"`
			Type    string      `json:"type"`
			Company *CompanyDTO `json:"company"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}
	if response.Data.Company == nil {
		return nil, fmt.Errorf("auth service returned empty company payload")
	}
	return response.Data.Company, nil
}

type CompanyMemberDetail struct {
	AccountID      string `json:"account_id"`
	Email          string `json:"email"`
	Phone          string `json:"phone,omitempty"`
	Name           string `json:"name"`
	AvatarURL      string `json:"avatar_url"`
	Profile        string `json:"profile"`
	FunctionalRole string `json:"functional_role"`
	IsActive       bool   `json:"is_active"`
}

var (
	ErrStepUpRequired    = errors.New("step-up security code required")
	ErrStepUpInvalid     = errors.New("step-up security code invalid or expired")
	ErrStepUpRateLimited = errors.New("too many step-up attempts")
	ErrStepUpUnavailable = errors.New("step-up verification service unavailable")
)

// VerifyScopedStepUp validates a purpose-, tenant-, and resource-bound MFA
// step-up code via toca-auth's internal endpoint.
func (c *AuthClient) VerifyScopedStepUp(ctx context.Context, accountID, tenantID, action, resourceID, securityCode string) error {
	if c == nil || c.BaseClient == nil {
		return ErrStepUpUnavailable
	}
	if strings.TrimSpace(securityCode) == "" {
		return ErrStepUpRequired
	}
	payload, err := json.Marshal(map[string]string{
		"account_id":    strings.TrimSpace(accountID),
		"tenant_id":     strings.TrimSpace(tenantID),
		"action":        strings.TrimSpace(action),
		"resource_id":   strings.TrimSpace(resourceID),
		"security_code": strings.TrimSpace(securityCode),
	})
	if err != nil {
		return ErrStepUpUnavailable
	}
	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodPost, "/api/v1/auth/internal/verify-step-up", bytes.NewReader(payload), tenantID)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrStepUpUnavailable, err)
	}
	defer drainAndClose(resp.Body)
	switch resp.StatusCode {
	case http.StatusOK:
		return nil
	case http.StatusBadRequest:
		return ErrStepUpInvalid
	case http.StatusForbidden:
		return ErrStepUpRequired
	case http.StatusTooManyRequests:
		return ErrStepUpRateLimited
	default:
		return fmt.Errorf("%w: auth returned %d", ErrStepUpUnavailable, resp.StatusCode)
	}
}

func (c *AuthClient) ListCompanyMembersInternal(ctx context.Context, companyID string, functionalRole string) ([]CompanyMemberDetail, error) {
	path := fmt.Sprintf("/api/v1/auth/internal/companies/%s/members", url.PathEscape(companyID))
	if functionalRole != "" {
		path += fmt.Sprintf("?functional_role=%s", url.QueryEscape(functionalRole))
	}

	resp, err := c.BaseClient.DoWithTenant(ctx, http.MethodGet, path, nil, companyID)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("auth service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []CompanyMemberDetail `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}
