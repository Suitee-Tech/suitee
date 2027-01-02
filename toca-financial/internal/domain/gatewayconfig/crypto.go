package gatewayconfig

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"strings"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
)

const (
	FieldAPIKey        = "api_key"
	FieldWebhookSecret = "webhook_secret"
	FieldWebhookKey    = "webhook_key"
)

// Cipher wraps pkg/crypto's versioned AES-256-GCM Keyring with mandatory AAD
// binding every secret to (tenant_id, gateway_config_id, provider, environment, field_name).
type Cipher struct {
	keyring *pkgcrypto.Keyring
}

// NewCipherFromEnv builds a Cipher from:
//   - PAYMENT_GATEWAY_CREDENTIALS_ENC_KEY (64 hex chars, active key)
//   - PAYMENT_GATEWAY_ACTIVE_KEY_VERSION (int >= 1, default 1)
//   - PAYMENT_GATEWAY_CREDENTIALS_ENC_KEYS (optional "1:<hex64>,2:<hex64>")
func NewCipherFromEnv() (*Cipher, error) {
	activeHex := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_CREDENTIALS_ENC_KEY"))
	keyringRaw := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_CREDENTIALS_ENC_KEYS"))
	if activeHex == "" && keyringRaw == "" {
		return nil, ErrCryptoKeyMissing
	}
	activeVer := 1
	if v := strings.TrimSpace(os.Getenv("PAYMENT_GATEWAY_ACTIVE_KEY_VERSION")); v != "" {
		parsed, err := strconv.Atoi(v)
		if err != nil || parsed < 1 {
			return nil, fmt.Errorf("%w: invalid PAYMENT_GATEWAY_ACTIVE_KEY_VERSION", ErrCryptoKeyMissing)
		}
		activeVer = parsed
	}
	kr, err := pkgcrypto.ParseKeyring(activeHex, activeVer, keyringRaw)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCryptoKeyMissing, err)
	}
	return &Cipher{keyring: kr}, nil
}

// NewCipher creates a Cipher from an already parsed Keyring (useful in tests).
func NewCipher(kr *pkgcrypto.Keyring) (*Cipher, error) {
	if kr == nil {
		return nil, ErrCryptoKeyMissing
	}
	return &Cipher{keyring: kr}, nil
}

func (c *Cipher) ActiveKeyVersion() int {
	if c == nil || c.keyring == nil {
		return 1
	}
	return c.keyring.ActiveVersion
}

// BuildAAD returns the canonical Additional Authenticated Data binding a
// ciphertext envelope to a single tenant, config row, environment, and column.
func BuildAAD(tenantID, configID, provider string, env Environment, fieldName string) []byte {
	return []byte(strings.Join([]string{
		strings.TrimSpace(tenantID),
		strings.TrimSpace(configID),
		strings.ToLower(strings.TrimSpace(provider)),
		string(env),
		fieldName,
	}, "|"))
}

func (c *Cipher) EncryptField(tenantID, configID, provider string, env Environment, fieldName, plaintext string) (string, int, error) {
	if c == nil || c.keyring == nil {
		return "", 0, ErrCryptoKeyMissing
	}
	aad := BuildAAD(tenantID, configID, provider, env, fieldName)
	out, ver, err := c.keyring.EncryptString(aad, plaintext)
	if err != nil {
		if errors.Is(err, pkgcrypto.ErrKeyInvalid) {
			return "", 0, fmt.Errorf("%w: %v", ErrCryptoKeyMissing, err)
		}
		return "", 0, err
	}
	return out, ver, nil
}

func (c *Cipher) DecryptField(tenantID, configID, provider string, env Environment, fieldName, envelope string) (string, int, error) {
	if c == nil || c.keyring == nil {
		return "", 0, ErrCryptoKeyMissing
	}
	aad := BuildAAD(tenantID, configID, provider, env, fieldName)
	plain, ver, err := c.keyring.DecryptString(aad, envelope)
	if err != nil {
		switch {
		case errors.Is(err, pkgcrypto.ErrEnvelopeInvalid):
			return "", 0, fmt.Errorf("%w: %v", ErrCryptoEnvelopeInvalid, err)
		case errors.Is(err, pkgcrypto.ErrKeyInvalid):
			return "", 0, fmt.Errorf("%w: %v", ErrCryptoKeyMissing, err)
		default:
			return "", 0, err
		}
	}
	return plain, ver, nil
}

// GenerateWebhookKey creates an opaque, URL-safe webhook routing token.
func GenerateWebhookKey() (string, error) {
	raw := make([]byte, 24)
	if _, err := io.ReadFull(rand.Reader, raw); err != nil {
		return "", fmt.Errorf("generate webhook key: %w", err)
	}
	return "whk_" + base64.RawURLEncoding.EncodeToString(raw), nil
}

// HashWebhookKey returns the SHA-256 hex digest stored for O(1) webhook lookup
// without persisting the raw URL secret in plaintext.
func HashWebhookKey(rawKey string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(rawKey)))
	return hex.EncodeToString(sum[:])
}

// HashDocument returns a keyed HMAC-SHA256 hex digest of a normalized CPF/CNPJ
// using a domain-separated pepper key (never plain SHA-256, which is trivially
// brute-forced over the 11-digit CPF space).
func HashDocument(pepper []byte, docDigits string) (string, error) {
	if len(pepper) < pkgcrypto.KeySizeBytes {
		return "", ErrCryptoKeyMissing
	}
	clean := onlyDigits(docDigits)
	if clean == "" {
		return "", nil
	}
	mac := hmac.New(sha256.New, pepper)
	_, _ = mac.Write([]byte("pg-doc:"))
	_, _ = mac.Write([]byte(clean))
	return hex.EncodeToString(mac.Sum(nil)), nil
}

// DeriveDocPepper derives a domain-separated document hashing pepper from the
// active keyring master key.
func (c *Cipher) DeriveDocPepper() ([]byte, error) {
	if c == nil || c.keyring == nil {
		return nil, ErrCryptoKeyMissing
	}
	active, ok := c.keyring.Keys[c.keyring.ActiveVersion]
	if !ok {
		return nil, ErrCryptoKeyMissing
	}
	return pkgcrypto.DeriveKey(active, "payment-gateway-doc-hash")
}

// Last4 returns the trailing 4 characters (or fewer for short strings).
func Last4(s string) string {
	s = strings.TrimSpace(s)
	if len(s) <= 4 {
		return s
	}
	return s[len(s)-4:]
}

// Last6 returns the trailing 6 characters (or fewer for short strings).
func Last6(s string) string {
	s = strings.TrimSpace(s)
	if len(s) <= 6 {
		return s
	}
	return s[len(s)-6:]
}

func onlyDigits(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}
