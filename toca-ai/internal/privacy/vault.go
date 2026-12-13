package privacy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
	"github.com/redis/go-redis/v9"
)

var (
	ErrRevealRateLimited = errors.New("pii reveal rate limit exceeded")
	ErrTokenNotFound     = errors.New("pii token not found or expired")
	ErrRevealForbidden   = errors.New("pii kind cannot be revealed in chat")
	ErrVaultConflict     = errors.New("pii vault concurrent modification")
)

// VaultStore persists encrypted per-conversation PII vaults and reveal rate limits.
type VaultStore interface {
	Load(ctx context.Context, scope Scope) (*VaultState, error)
	Save(ctx context.Context, scope Scope, state *VaultState) error
	Delete(ctx context.Context, scope Scope) error
	DeleteAllAccount(ctx context.Context, tenantID, accountID string) error
	AllowReveal(ctx context.Context, tenantID, accountID string, limit int, window time.Duration) (bool, error)
	TryClaimAction(ctx context.Context, scope Scope, actionID string, ttl time.Duration) (bool, error)
}

type redisKV interface {
	Get(ctx context.Context, key string) (string, error)
	Set(ctx context.Context, key string, value string, ttl time.Duration) error
	CASSet(ctx context.Context, key string, hasExpected bool, expected string, value string, ttl time.Duration) (bool, error)
	SetNX(ctx context.Context, key string, value string, ttl time.Duration) (bool, error)
	Del(ctx context.Context, keys ...string) error
	ScanKeys(ctx context.Context, pattern string) ([]string, error)
	IncrWithWindow(ctx context.Context, key string, window time.Duration) (int64, error)
}

type goRedisAdapter struct {
	c *redis.Client
}

func (a goRedisAdapter) Get(ctx context.Context, key string) (string, error) {
	val, err := a.c.Get(ctx, key).Result()
	if errors.Is(err, redis.Nil) {
		return "", redis.Nil
	}
	return val, err
}

func (a goRedisAdapter) Set(ctx context.Context, key string, value string, ttl time.Duration) error {
	return a.c.Set(ctx, key, value, ttl).Err()
}

const casSetLua = `
local cur = redis.call("GET", KEYS[1])
if ARGV[1] == "0" then
	if not cur then
		redis.call("SET", KEYS[1], ARGV[3], "PX", tonumber(ARGV[4]))
		return 1
	end
	return 0
end
if cur == ARGV[2] then
	redis.call("SET", KEYS[1], ARGV[3], "PX", tonumber(ARGV[4]))
	return 1
end
return 0
`

var casSetScript = redis.NewScript(casSetLua)

func (a goRedisAdapter) CASSet(ctx context.Context, key string, hasExpected bool, expected string, value string, ttl time.Duration) (bool, error) {
	flag := "0"
	if hasExpected {
		flag = "1"
	}
	ttlMs := ttl.Milliseconds()
	if ttlMs <= 0 {
		ttlMs = DefaultTTL.Milliseconds()
	}
	res, err := casSetScript.Run(ctx, a.c, []string{key}, flag, expected, value, ttlMs).Int64()
	if err != nil {
		return false, err
	}
	return res == 1, nil
}

func (a goRedisAdapter) SetNX(ctx context.Context, key string, value string, ttl time.Duration) (bool, error) {
	return a.c.SetNX(ctx, key, value, ttl).Result()
}

func (a goRedisAdapter) Del(ctx context.Context, keys ...string) error {
	return a.c.Del(ctx, keys...).Err()
}

func (a goRedisAdapter) ScanKeys(ctx context.Context, pattern string) ([]string, error) {
	iter := a.c.Scan(ctx, 0, pattern, 100).Iterator()
	var keys []string
	for iter.Next(ctx) {
		keys = append(keys, iter.Val())
	}
	return keys, iter.Err()
}

const incrWithWindowLua = `
local current = redis.call("INCR", KEYS[1])
local ttl = redis.call("PTTL", KEYS[1])
if current == 1 or ttl < 0 then
	redis.call("PEXPIRE", KEYS[1], tonumber(ARGV[1]))
end
return current
`

var incrWithWindowScript = redis.NewScript(incrWithWindowLua)

func (a goRedisAdapter) IncrWithWindow(ctx context.Context, key string, window time.Duration) (int64, error) {
	windowMs := window.Milliseconds()
	if windowMs <= 0 {
		windowMs = int64(time.Second / time.Millisecond)
	}
	res, err := incrWithWindowScript.Run(ctx, a.c, []string{key}, windowMs).Int64()
	if err != nil {
		return 0, err
	}
	return res, nil
}

// RedisVaultStore encrypts each VaultState with AES-256-GCM before storing in Redis
// under keys scoped to tenantID:accountID:conversationID.
type RedisVaultStore struct {
	kv  redisKV
	key []byte
	ttl time.Duration
}

// NewRedisVaultStore builds an encrypted Redis-backed vault store. If ttl <= 0, DefaultTTL is used.
func NewRedisVaultStore(client *redis.Client, key []byte, ttl time.Duration) (*RedisVaultStore, error) {
	if client == nil {
		return nil, errors.New("redis client is nil")
	}
	return newRedisVaultStoreWithKV(goRedisAdapter{c: client}, key, ttl)
}

func newRedisVaultStoreWithKV(kv redisKV, key []byte, ttl time.Duration) (*RedisVaultStore, error) {
	if kv == nil {
		return nil, errors.New("redis kv is nil")
	}
	if len(key) != pkgcrypto.KeySizeBytes {
		return nil, pkgcrypto.ErrKeyInvalid
	}
	if ttl <= 0 {
		ttl = DefaultTTL
	}
	copiedKey := append([]byte(nil), key...)
	return &RedisVaultStore{kv: kv, key: copiedKey, ttl: ttl}, nil
}

func vaultRedisKey(scope Scope) string {
	return fmt.Sprintf("ai:pii:%s:%s:%s", scope.TenantID, scope.AccountID, scope.ConversationID)
}

func revealRateLimitKey(tenantID, accountID string) string {
	return fmt.Sprintf("ai:pii:rl:%s:%s", tenantID, accountID)
}

func actionClaimKey(scope Scope, actionID string) string {
	return fmt.Sprintf("ai:pii:claim:%s:%s:%s:%s", scope.TenantID, scope.AccountID, scope.ConversationID, strings.TrimSpace(actionID))
}

func (s *RedisVaultStore) Load(ctx context.Context, scope Scope) (*VaultState, error) {
	if scope.TenantID == "" || scope.AccountID == "" || scope.ConversationID == "" {
		return newVaultState(), nil
	}
	env, err := s.kv.Get(ctx, vaultRedisKey(scope))
	if errors.Is(err, redis.Nil) {
		st := newVaultState()
		st.casLoaded = true
		st.casEnv = ""
		return st, nil
	}
	if err != nil {
		return nil, fmt.Errorf("load redis pii vault: %w", err)
	}
	plain, err := pkgcrypto.DecryptBytes(s.key, env)
	if err != nil {
		return nil, fmt.Errorf("decrypt redis pii vault: %w", err)
	}
	state := newVaultState()
	if err := json.Unmarshal(plain, state); err != nil {
		return nil, fmt.Errorf("unmarshal redis pii vault: %w", err)
	}
	ensureVaultMaps(state)
	state.casLoaded = true
	state.casEnv = env
	return state, nil
}

func (s *RedisVaultStore) Save(ctx context.Context, scope Scope, state *VaultState) error {
	if state == nil || (len(state.ByToken) == 0 && len(state.PendingActions) == 0) || scope.TenantID == "" || scope.AccountID == "" || scope.ConversationID == "" {
		return nil
	}
	ensureVaultMaps(state)
	next := cloneVaultState(state)
	next.Version++
	raw, err := json.Marshal(next)
	if err != nil {
		return fmt.Errorf("marshal pii vault: %w", err)
	}
	env, err := pkgcrypto.EncryptBytes(s.key, raw)
	if err != nil {
		return fmt.Errorf("encrypt pii vault: %w", err)
	}
	hasExpected := state.casEnv != ""
	ok, err := s.kv.CASSet(ctx, vaultRedisKey(scope), hasExpected, state.casEnv, env, s.ttl)
	if err != nil {
		return fmt.Errorf("save redis pii vault: %w", err)
	}
	if !ok {
		return ErrVaultConflict
	}
	state.Version = next.Version
	state.casLoaded = true
	state.casEnv = env
	return nil
}

func (s *RedisVaultStore) TryClaimAction(ctx context.Context, scope Scope, actionID string, ttl time.Duration) (bool, error) {
	if scope.TenantID == "" || scope.AccountID == "" || scope.ConversationID == "" || strings.TrimSpace(actionID) == "" {
		return true, nil
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	return s.kv.SetNX(ctx, actionClaimKey(scope, actionID), "1", ttl)
}

func (s *RedisVaultStore) Delete(ctx context.Context, scope Scope) error {
	if scope.TenantID == "" || scope.AccountID == "" || scope.ConversationID == "" {
		return nil
	}
	return s.kv.Del(ctx, vaultRedisKey(scope))
}

func (s *RedisVaultStore) DeleteAllAccount(ctx context.Context, tenantID, accountID string) error {
	if tenantID == "" || accountID == "" {
		return nil
	}
	pattern := fmt.Sprintf("ai:pii:%s:%s:*", tenantID, accountID)
	keys, err := s.kv.ScanKeys(ctx, pattern)
	if err != nil {
		return err
	}
	if len(keys) > 0 {
		return s.kv.Del(ctx, keys...)
	}
	return nil
}

func (s *RedisVaultStore) AllowReveal(ctx context.Context, tenantID, accountID string, limit int, window time.Duration) (bool, error) {
	if limit <= 0 {
		limit = RevealLimit
	}
	if window <= 0 {
		window = RevealWindow
	}
	key := revealRateLimitKey(tenantID, accountID)
	count, err := s.kv.IncrWithWindow(ctx, key, window)
	if err != nil {
		return false, err
	}
	return count <= int64(limit), nil
}

// MemoryVaultStore stores vaults strictly in process memory (for OCR single-request
// extraction and deterministic unit tests without Redis).
type MemoryVaultStore struct {
	mu      sync.Mutex
	vaults  map[string]*VaultState
	reveals map[string][]time.Time
	claims  map[string]time.Time
}

func NewMemoryVaultStore() *MemoryVaultStore {
	return &MemoryVaultStore{
		vaults:  make(map[string]*VaultState),
		reveals: make(map[string][]time.Time),
		claims:  make(map[string]time.Time),
	}
}

func (m *MemoryVaultStore) Load(_ context.Context, scope Scope) (*VaultState, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	st, ok := m.vaults[vaultRedisKey(scope)]
	if !ok {
		return newVaultState(), nil
	}
	return cloneVaultState(st), nil
}

func (m *MemoryVaultStore) Save(_ context.Context, scope Scope, state *VaultState) error {
	if state == nil || (len(state.ByToken) == 0 && len(state.PendingActions) == 0) {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	key := vaultRedisKey(scope)
	if cur, exists := m.vaults[key]; exists && cur.Version != state.Version {
		return ErrVaultConflict
	}
	next := cloneVaultState(state)
	next.Version++
	m.vaults[key] = next
	state.Version = next.Version
	return nil
}

func (m *MemoryVaultStore) TryClaimAction(_ context.Context, scope Scope, actionID string, ttl time.Duration) (bool, error) {
	if scope.TenantID == "" || scope.AccountID == "" || scope.ConversationID == "" || strings.TrimSpace(actionID) == "" {
		return true, nil
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.claims == nil {
		m.claims = make(map[string]time.Time)
	}
	now := time.Now()
	k := actionClaimKey(scope, actionID)
	if exp, ok := m.claims[k]; ok && now.Before(exp) {
		return false, nil
	}
	m.claims[k] = now.Add(ttl)
	return true, nil
}

func (m *MemoryVaultStore) Delete(_ context.Context, scope Scope) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.vaults, vaultRedisKey(scope))
	return nil
}

func (m *MemoryVaultStore) DeleteAllAccount(_ context.Context, tenantID, accountID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	prefix := fmt.Sprintf("ai:pii:%s:%s:", tenantID, accountID)
	for k := range m.vaults {
		if strings.HasPrefix(k, prefix) {
			delete(m.vaults, k)
		}
	}
	return nil
}

func (m *MemoryVaultStore) AllowReveal(_ context.Context, tenantID, accountID string, limit int, window time.Duration) (bool, error) {
	if limit <= 0 {
		limit = RevealLimit
	}
	if window <= 0 {
		window = RevealWindow
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	key := revealRateLimitKey(tenantID, accountID)
	now := time.Now()
	cutoff := now.Add(-window)
	prev := m.reveals[key]
	kept := make([]time.Time, 0, len(prev)+1)
	for _, ts := range prev {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	if len(kept) >= limit {
		m.reveals[key] = kept
		return false, nil
	}
	kept = append(kept, now)
	m.reveals[key] = kept
	return true, nil
}

func ensureVaultMaps(st *VaultState) {
	if st.NextSeq == nil {
		st.NextSeq = make(map[string]int)
	}
	if st.ByToken == nil {
		st.ByToken = make(map[string]VaultEntry)
	}
	if st.ByValueKey == nil {
		st.ByValueKey = make(map[string]string)
	}
	if st.PendingActions == nil {
		st.PendingActions = make(map[string]map[string]any)
	}
}

func cloneVaultState(src *VaultState) *VaultState {
	dst := newVaultState()
	if src == nil {
		return dst
	}
	dst.Version = src.Version
	dst.casLoaded = src.casLoaded
	dst.casEnv = src.casEnv
	for k, v := range src.NextSeq {
		dst.NextSeq[k] = v
	}
	for k, v := range src.ByToken {
		dst.ByToken[k] = v
	}
	for k, v := range src.ByValueKey {
		dst.ByValueKey[k] = v
	}
	for k, v := range src.PendingActions {
		if cloned, ok := cloneAnyValue(v).(map[string]any); ok {
			dst.PendingActions[k] = cloned
		}
	}
	return dst
}

func cloneAnyValue(node any) any {
	switch v := node.(type) {
	case map[string]any:
		out := make(map[string]any, len(v))
		for k, child := range v {
			out[k] = cloneAnyValue(child)
		}
		return out
	case []any:
		out := make([]any, len(v))
		for i, child := range v {
			out[i] = cloneAnyValue(child)
		}
		return out
	default:
		return node
	}
}
