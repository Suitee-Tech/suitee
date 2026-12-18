package service

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/auth"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/logger"
)

type evalStore interface {
	Eval(ctx context.Context, script string, keys []string, args ...interface{}) (interface{}, error)
}

type totpProvider interface {
	AssociateSoftwareToken(ctx context.Context, accessToken, challengeSession string) (secret string, nextSession string, err error)
	VerifySoftwareToken(ctx context.Context, accessToken, challengeSession, code, deviceName string) (nextSession string, err error)
	SetUserTOTPMFA(ctx context.Context, identifier string, enabled bool) error
	RespondToSoftwareTokenChallenge(ctx context.Context, challengeSession, email, code string) (*supabaseauth.Session, error)
}

type userActivator interface {
	ActivateUserWithPassword(ctx context.Context, email, password string) (string, error)
}

type userExistenceChecker interface {
	HasUser(ctx context.Context, identifier string) (bool, error)
}

type userSubjectChecker interface {
	GetUserSubjectSub(ctx context.Context, identifier string) (exists bool, sub string, err error)
}

type recoveryTokenIssuer interface {
	IssueRecoveryToken(ctx context.Context, email string) (string, error)
}

type cognitoUsernameResolver interface {
	ResolveCognitoUsernameByEmail(ctx context.Context, email string) (string, bool, error)
}

type getDelStore interface {
	GetDel(ctx context.Context, key string) (string, error)
}

const setNXLuaScript = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return 0
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`

const incrWithTTLLuaScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`

// claimKeyOnceAtomic usa SET NX atômico via Lua no Redis; falha fechado se o Redis retornar erro.
func claimKeyOnceAtomic(ctx context.Context, store otpStore, key, value string, ttl time.Duration) (bool, error) {
	if isNilOTPStore(store) {
		return false, ErrAuthUpstreamUnavailable
	}
	if eval, ok := store.(evalStore); ok {
		ttlSec := int64(ttl.Seconds())
		if ttlSec <= 0 {
			ttlSec = 90
		}
		res, err := eval.Eval(ctx, setNXLuaScript, []string{key}, value, ttlSec)
		if err != nil {
			return false, ErrAuthUpstreamUnavailable
		}
		switch v := res.(type) {
		case int64:
			return v == 1, nil
		case int:
			return v == 1, nil
		default:
			return false, ErrAuthUpstreamUnavailable
		}
	}
	otpCodeStoreMu.Lock()
	defer otpCodeStoreMu.Unlock()
	if existing, err := store.Get(ctx, key); err == nil && existing != "" {
		return false, nil
	}
	if err := store.Set(ctx, key, value, ttl); err != nil {
		return false, err
	}
	return true, nil
}

// consumeKeyOnceAtomic garante consumo single-use no Redis (GETDEL / mutex fallback).
func consumeKeyOnceAtomic(ctx context.Context, store otpStore, key string) (string, bool, error) {
	if isNilOTPStore(store) {
		return "", false, auth.ErrMFAChallengeExpired
	}
	if gd, ok := store.(getDelStore); ok {
		raw, err := gd.GetDel(ctx, key)
		if err != nil || strings.TrimSpace(raw) == "" {
			return "", false, auth.ErrMFAChallengeExpired
		}
		return raw, true, nil
	}
	otpCodeStoreMu.Lock()
	defer otpCodeStoreMu.Unlock()
	raw, err := store.Get(ctx, key)
	if err != nil || strings.TrimSpace(raw) == "" {
		return "", false, auth.ErrMFAChallengeExpired
	}
	_ = store.Delete(ctx, key)
	return raw, true, nil
}

// incrementFailureAttemptAtomic incrementa contador de tentativas falhas sem resetar TTL existente.
func incrementFailureAttemptAtomic(ctx context.Context, store otpStore, key string, ttl time.Duration) int64 {
	if isNilOTPStore(store) {
		return 0
	}
	if eval, ok := store.(evalStore); ok {
		ttlSec := int64(ttl.Seconds())
		if ttlSec <= 0 {
			ttlSec = 300
		}
		res, err := eval.Eval(ctx, incrWithTTLLuaScript, []string{key}, ttlSec)
		if err == nil {
			switch v := res.(type) {
			case int64:
				return v
			case int:
				return int64(v)
			}
		}
	}
	otpCodeStoreMu.Lock()
	defer otpCodeStoreMu.Unlock()
	var current int64
	if raw, err := store.Get(ctx, key); err == nil {
		current, _ = strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	}
	current++
	_ = store.Set(ctx, key, strconv.FormatInt(current, 10), ttl)
	return current
}

type adminGlobalSignOutProvider interface {
	AdminGlobalSignOut(ctx context.Context, identifier string) error
}

type credentialServiceUpdater interface {
	UpdateCredentialService(ctx context.Context, cred *auth.Credential) error
}

var otpCodeStoreMu sync.Mutex

const verifyCodeLuaScript = `
local key = KEYS[1]
local gotHash = ARGV[1]
local maxAttempts = tonumber(ARGV[2])
local raw = redis.call('GET', key)
if not raw then return 'missing' end
local sep1 = string.find(raw, '|', 1, true)
if not sep1 then
  redis.call('DEL', key)
  return 'invalid'
end
local expectedHash = string.sub(raw, 1, sep1 - 1)
local rest = string.sub(raw, sep1 + 1)
local sep2 = string.find(rest, '|', 1, true)
local attemptsStr = rest
local prevHash = ''
if sep2 then
  attemptsStr = string.sub(rest, 1, sep2 - 1)
  prevHash = string.sub(rest, sep2 + 1)
end
local attempts = tonumber(attemptsStr)
if not attempts or attempts >= maxAttempts then
  redis.call('DEL', key)
  return 'max_attempts'
end
if expectedHash == gotHash or (prevHash ~= '' and prevHash == gotHash) then
  redis.call('DEL', key)
  return 'ok'
end
local nextAttempts = attempts + 1
if nextAttempts >= maxAttempts then
  redis.call('DEL', key)
  return 'max_attempts'
end
local updated = expectedHash .. '|' .. tostring(nextAttempts)
if prevHash ~= '' then
  updated = updated .. '|' .. prevHash
end
local pttl = redis.call('PTTL', key)
if pttl and pttl > 0 then
  redis.call('SET', key, updated, 'PX', pttl)
else
  redis.call('SET', key, updated, 'KEEPTTL')
end
return 'mismatch'
`

// verifyStoredCodeAtomic valida um código de 6 dígitos usando Lua atômica no Redis
// (preservando PTTL restante, código anterior em grace-window de reenvio e consumindo no acerto).
func verifyStoredCodeAtomic(ctx context.Context, store otpStore, prefix, identifier, code string, ttl time.Duration) error {
	if isNilOTPStore(store) {
		return errInvalidOrExpiredCode
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return errInvalidOrExpiredCode
	}
	key := codeKey(prefix, identifier)
	gotHash := hashVerificationCode(code)

	if es, ok := store.(evalStore); ok {
		res, err := es.Eval(ctx, verifyCodeLuaScript, []string{key}, gotHash, maxOTPVerifyAttempts)
		if err != nil {
			logger.Warn("otp.redis_eval_failed", "prefix", prefix, "error", err)
			return errInvalidOrExpiredCode
		}
		if fmt.Sprint(res) == "ok" {
			return nil
		}
		return errInvalidOrExpiredCode
	}

	otpCodeStoreMu.Lock()
	defer otpCodeStoreMu.Unlock()

	raw, err := store.Get(ctx, key)
	if err != nil || strings.TrimSpace(raw) == "" {
		return errInvalidOrExpiredCode
	}
	expectedHash, attempts, prevHash, ok := parseStoredCodeRecord(raw)
	if !ok || attempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}
	matchCurr := subtle.ConstantTimeCompare([]byte(expectedHash), []byte(gotHash)) == 1
	matchPrev := prevHash != "" && subtle.ConstantTimeCompare([]byte(prevHash), []byte(gotHash)) == 1
	if matchCurr || matchPrev {
		_ = store.Delete(ctx, key)
		return nil
	}
	nextAttempts := attempts + 1
	if nextAttempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	_ = store.Set(ctx, key, formatStoredCodeRecord(expectedHash, nextAttempts, prevHash), ttl)
	return errInvalidOrExpiredCode
}

// securityRateLimiter aplica cota fixa por chave com suporte a Allowed/Record/Reset.
type securityRateLimiter struct {
	store    otpStore
	prefix   string
	limit    int
	window   time.Duration
	mu       sync.Mutex
	inMemory map[string]otpWindowEntry
}

func newSecurityRateLimiter(store otpStore, prefix string, limit int, window time.Duration) *securityRateLimiter {
	if isNilOTPStore(store) {
		store = nil
	}
	if limit <= 0 {
		limit = 5
	}
	if window <= 0 {
		window = 15 * time.Minute
	}
	return &securityRateLimiter{
		store:    store,
		prefix:   prefix,
		limit:    limit,
		window:   window,
		inMemory: make(map[string]otpWindowEntry),
	}
}

func (l *securityRateLimiter) key(identifier string) string {
	norm := strings.ToLower(strings.TrimSpace(identifier))
	sum := sha256.Sum256([]byte(norm))
	return l.prefix + hex.EncodeToString(sum[:12])
}

func (l *securityRateLimiter) Allowed(ctx context.Context, identifier string) bool {
	if l == nil {
		return true
	}
	k := l.key(identifier)
	if _, isAtomic := l.store.(atomicOTPStore); isAtomic && l.store != nil {
		raw, err := l.store.Get(ctx, k)
		if err == nil && strings.TrimSpace(raw) != "" {
			if count, convErr := strconv.Atoi(strings.TrimSpace(raw)); convErr == nil {
				return count < l.limit
			}
		}
		if err == nil {
			return true
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.inMemory[k]
	if !ok || time.Now().After(entry.expiresAt) {
		return true
	}
	return entry.count < l.limit
}

func (l *securityRateLimiter) Record(ctx context.Context, identifier string) bool {
	if l == nil {
		return true
	}
	k := l.key(identifier)
	if atomic, ok := l.store.(atomicOTPStore); ok && l.store != nil {
		count, err := atomic.Incr(ctx, k)
		if err == nil {
			if count == 1 {
				_ = atomic.Expire(ctx, k, l.window)
			}
			return count <= int64(l.limit)
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	entry, ok := l.inMemory[k]
	if !ok || now.After(entry.expiresAt) {
		l.inMemory[k] = otpWindowEntry{count: 1, expiresAt: now.Add(l.window)}
		return true
	}
	entry.count++
	l.inMemory[k] = entry
	return entry.count <= l.limit
}

func (l *securityRateLimiter) Allow(ctx context.Context, identifier string) bool {
	if !l.Allowed(ctx, identifier) {
		return false
	}
	return l.Record(ctx, identifier)
}

func (l *securityRateLimiter) Reset(ctx context.Context, identifier string) {
	if l == nil {
		return
	}
	k := l.key(identifier)
	if l.store != nil {
		_ = l.store.Delete(ctx, k)
	}
	l.mu.Lock()
	delete(l.inMemory, k)
	l.mu.Unlock()
}

// ─── TOTP & Recovery Crypto Helpers (RFC 6238 + AES-256-GCM) ──────────────────

func generateBase32Secret() (string, error) {
	raw := make([]byte, 20)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw), nil
}

func buildTOTPURI(issuer, accountName, secret string) string {
	if strings.TrimSpace(issuer) == "" {
		issuer = "Suitee"
	}
	label := url.PathEscape(issuer + ":" + strings.TrimSpace(accountName))
	q := url.Values{}
	q.Set("secret", strings.ToUpper(strings.TrimSpace(secret)))
	q.Set("issuer", issuer)
	q.Set("algorithm", "SHA1")
	q.Set("digits", "6")
	q.Set("period", "30")
	return "otpauth://totp/" + label + "?" + q.Encode()
}

func generateTOTPCode(secret string, step int64) (string, error) {
	clean := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(secret), " ", ""))
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(clean)
	if err != nil {
		key, err = base32.StdEncoding.DecodeString(clean)
		if err != nil {
			return "", fmt.Errorf("invalid base32 totp secret: %w", err)
		}
	}
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	_, _ = mac.Write(msg[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0x0f
	bin := (uint32(sum[offset]&0x7f) << 24) |
		(uint32(sum[offset+1]) << 16) |
		(uint32(sum[offset+2]) << 8) |
		uint32(sum[offset+3])
	otp := bin % 1000000
	return fmt.Sprintf("%06d", otp), nil
}

func verifyTOTPCode(secret, code string, now time.Time) bool {
	code = strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(code), " ", ""), "-", "")
	if len(code) != 6 {
		return false
	}
	for _, ch := range code {
		if ch < '0' || ch > '9' {
			return false
		}
	}
	currentStep := now.Unix() / 30
	matched := false
	for _, delta := range []int64{-1, 0, 1} {
		expected, err := generateTOTPCode(secret, currentStep+delta)
		if err != nil {
			continue
		}
		if subtle.ConstantTimeCompare([]byte(expected), []byte(code)) == 1 {
			matched = true
		}
	}
	return matched
}

func generateRecoveryCodes(count int, accountID string) (plain []string, hashed []string, err error) {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	plain = make([]string, 0, count)
	hashed = make([]string, 0, count)
	for i := 0; i < count; i++ {
		var raw [8]byte
		for j := 0; j < 8; j++ {
			n, rerr := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
			if rerr != nil {
				return nil, nil, rerr
			}
			raw[j] = alphabet[n.Int64()]
		}
		formatted := string(raw[:4]) + "-" + string(raw[4:])
		plain = append(plain, formatted)
		hashed = append(hashed, hashRecoveryCode(accountID, formatted))
	}
	return plain, hashed, nil
}

func hashRecoveryCode(accountID, code string) string {
	norm := strings.ToUpper(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(code), "-", ""), " ", ""))
	sum := sha256.Sum256([]byte("rc1:" + strings.TrimSpace(accountID) + ":" + norm))
	return "rc1:" + hex.EncodeToString(sum[:])
}

func consumeRecoveryCodeHash(hashes []string, accountID, code string) ([]string, bool) {
	if len(hashes) == 0 {
		return hashes, false
	}
	got := []byte(hashRecoveryCode(accountID, code))
	matchIdx := -1
	for i, h := range hashes {
		if subtle.ConstantTimeCompare([]byte(h), got) == 1 && matchIdx == -1 {
			matchIdx = i
		}
	}
	if matchIdx == -1 {
		return hashes, false
	}
	next := make([]string, 0, len(hashes)-1)
	next = append(next, hashes[:matchIdx]...)
	next = append(next, hashes[matchIdx+1:]...)
	return next, true
}

func encryptSecretAESGCM(plaintext, keyMaterial string) (string, error) {
	if strings.TrimSpace(plaintext) == "" {
		return "", nil
	}
	key := sha256.Sum256([]byte(keyMaterial))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return "v1:" + base64.RawURLEncoding.EncodeToString(sealed), nil
}

func decryptSecretAESGCM(enc, keyMaterial string) (string, error) {
	enc = strings.TrimSpace(enc)
	if enc == "" {
		return "", errors.New("empty encrypted secret")
	}
	rawEnc, ok := strings.CutPrefix(enc, "v1:")
	if !ok {
		return "", errors.New("unsupported encrypted secret format")
	}
	buf, err := base64.RawURLEncoding.DecodeString(rawEnc)
	if err != nil {
		return "", err
	}
	key := sha256.Sum256([]byte(keyMaterial))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(buf) < gcm.NonceSize() {
		return "", errors.New("corrupt encrypted secret")
	}
	nonce, ciphertext := buf[:gcm.NonceSize()], buf[gcm.NonceSize():]
	plain, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func generateOpaqueToken(numBytes int) (string, error) {
	if numBytes <= 0 {
		numBytes = 32
	}
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// isPasswordActivationPending indica se o cliente pré-cadastrado ainda não configurou uma senha definitiva.
func isPasswordActivationPending(ctx context.Context, provider interface{}, accHasClientRole bool, cred *auth.Credential, email string) (bool, error) {
	if cred != nil && cred.PasswordConfigured != nil {
		return !*cred.PasswordConfigured, nil
	}
	if checker, ok := provider.(userExistenceChecker); ok && strings.TrimSpace(email) != "" {
		exists, err := checker.HasUser(ctx, strings.ToLower(strings.TrimSpace(email)))
		if err != nil {
			return false, err
		}
		return !exists, nil
	}
	if accHasClientRole {
		return true, nil
	}
	return false, nil
}
