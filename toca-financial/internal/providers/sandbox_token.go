package providers

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

var ErrSandboxTokenInvalid = errors.New("sandbox checkout token invalid or expired")

// SandboxTokenClaims binds a simulated checkout link to a single sandbox
// charge and tenant with a strict expiry (default 24h).
type SandboxTokenClaims struct {
	TenantID        string `json:"tid"`
	ChargeID        string `json:"cid"`
	GatewayConfigID string `json:"gid,omitempty"`
	AmountCents     int64  `json:"amt"`
	ExpiresAt       int64  `json:"exp"`
}

// SignSandboxToken returns "<payload_b64>.<hmac_sha256_b64>" safe for URL #fragments.
func SignSandboxToken(key []byte, claims SandboxTokenClaims) (string, error) {
	if len(key) == 0 {
		return "", fmt.Errorf("%w: empty signing key", ErrSandboxTokenInvalid)
	}
	if strings.TrimSpace(claims.TenantID) == "" || strings.TrimSpace(claims.ChargeID) == "" || claims.ExpiresAt <= 0 {
		return "", fmt.Errorf("%w: incomplete claims", ErrSandboxTokenInvalid)
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	pB64 := base64.RawURLEncoding.EncodeToString(payload)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte("sbx-checkout:"))
	mac.Write([]byte(pB64))
	sigB64 := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return pB64 + "." + sigB64, nil
}

// VerifySandboxToken verifies signature (constant-time) and expiration.
func VerifySandboxToken(key []byte, token string, now time.Time) (*SandboxTokenClaims, error) {
	if len(key) == 0 {
		return nil, ErrSandboxTokenInvalid
	}
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return nil, ErrSandboxTokenInvalid
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte("sbx-checkout:"))
	mac.Write([]byte(parts[0]))
	expected := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expected)) {
		return nil, ErrSandboxTokenInvalid
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return nil, ErrSandboxTokenInvalid
	}
	var claims SandboxTokenClaims
	if err := json.Unmarshal(raw, &claims); err != nil {
		return nil, ErrSandboxTokenInvalid
	}
	if strings.TrimSpace(claims.TenantID) == "" || strings.TrimSpace(claims.ChargeID) == "" {
		return nil, ErrSandboxTokenInvalid
	}
	if now.IsZero() {
		now = time.Now().UTC()
	}
	if now.Unix() > claims.ExpiresAt {
		return nil, ErrSandboxTokenInvalid
	}
	return &claims, nil
}

// BuildSandboxCheckoutURL formats the isolated sandbox checkout URL using a
// URL fragment (#token=...) so tokens never appear in server access logs or Referer.
func BuildSandboxCheckoutURL(frontendBaseURL, chargeID, token string) string {
	base := strings.TrimRight(strings.TrimSpace(frontendBaseURL), "/")
	if base == "" {
		base = "https://app.suitee.com.br"
	}
	if token == "" {
		return fmt.Sprintf("%s/pagamentos/sandbox/%s", base, chargeID)
	}
	return fmt.Sprintf("%s/pagamentos/sandbox/%s#token=%s", base, chargeID, token)
}

func resolveSandboxSigningKey(cfg GatewayConfig) []byte {
	if len(cfg.SandboxTokenKey) > 0 {
		return cfg.SandboxTokenKey
	}
	if strings.TrimSpace(cfg.WebhookSecret) != "" {
		sum := sha256.Sum256([]byte("sandbox-token:" + cfg.WebhookSecret))
		return sum[:]
	}
	return nil
}
