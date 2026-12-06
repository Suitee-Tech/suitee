// Package crypto provides versioned AES-256-GCM authenticated encryption
// helpers shared across Toca microservices (e.g. Clicksign credentials and
// ephemeral AI PII tokenization vaults).
package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"strings"
)

const EnvelopeVersion = "v1"

// KeySizeBytes is the required length for AES-256 keys (32 bytes / 64 hex chars).
const KeySizeBytes = 32

var (
	// ErrKeyInvalid reports a missing, empty, or malformed AES-256 key.
	ErrKeyInvalid = errors.New("encryption key is missing or invalid")
	// ErrEnvelopeInvalid reports a malformed, unsupported, or tampered ciphertext envelope.
	ErrEnvelopeInvalid = errors.New("ciphertext envelope is invalid")
)

// KeyFromHex decodes a 64-character hexadecimal string into a 32-byte AES-256 key.
func KeyFromHex(raw string) ([]byte, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, fmt.Errorf("%w: key is empty", ErrKeyInvalid)
	}
	key, err := hex.DecodeString(raw)
	if err != nil || len(key) != KeySizeBytes {
		return nil, fmt.Errorf("%w: key must be 64 hex chars (32 bytes)", ErrKeyInvalid)
	}
	return key, nil
}

// NewRandomKey generates a cryptographically random 32-byte AES-256 key.
func NewRandomKey() ([]byte, error) {
	key := make([]byte, KeySizeBytes)
	if _, err := io.ReadFull(rand.Reader, key); err != nil {
		return nil, fmt.Errorf("generate random key: %w", err)
	}
	return key, nil
}

// DeriveKey derives a domain-separated 32-byte key from a 32-byte master key.
func DeriveKey(masterKey []byte, domain string) ([]byte, error) {
	if len(masterKey) != KeySizeBytes {
		return nil, fmt.Errorf("%w: master key must be 32 bytes", ErrKeyInvalid)
	}
	mac := hmac.New(sha256.New, masterKey)
	_, _ = mac.Write([]byte(domain))
	return mac.Sum(nil), nil
}

// Encrypt encrypts plaintext using AES-256-GCM and returns a versioned envelope
// formatted as "v1:<nonce_b64>:<ciphertext_b64>".
func Encrypt(key []byte, plaintext string) (string, error) {
	return EncryptBytes(key, []byte(plaintext))
}

// EncryptBytes encrypts raw bytes using AES-256-GCM and returns a versioned envelope.
func EncryptBytes(key []byte, plaintext []byte) (string, error) {
	if len(key) != KeySizeBytes {
		return "", fmt.Errorf("%w: key must be 32 bytes", ErrKeyInvalid)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nil, nonce, plaintext, nil)
	return EnvelopeVersion + ":" +
		base64.StdEncoding.EncodeToString(nonce) + ":" +
		base64.StdEncoding.EncodeToString(ciphertext), nil
}

// Decrypt decrypts a versioned AES-256-GCM envelope back to the original string.
func Decrypt(key []byte, envelope string) (string, error) {
	plain, err := DecryptBytes(key, envelope)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

// DecryptBytes decrypts a versioned AES-256-GCM envelope back to raw bytes.
func DecryptBytes(key []byte, envelope string) ([]byte, error) {
	parts := strings.Split(envelope, ":")
	if len(parts) != 3 || parts[0] != EnvelopeVersion {
		return nil, fmt.Errorf("%w: unsupported envelope", ErrEnvelopeInvalid)
	}
	nonce, err := base64.StdEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, fmt.Errorf("%w: bad nonce", ErrEnvelopeInvalid)
	}
	ciphertext, err := base64.StdEncoding.DecodeString(parts[2])
	if err != nil {
		return nil, fmt.Errorf("%w: bad ciphertext", ErrEnvelopeInvalid)
	}
	if len(key) != KeySizeBytes {
		return nil, fmt.Errorf("%w: key must be 32 bytes", ErrKeyInvalid)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(nonce) != gcm.NonceSize() {
		return nil, fmt.Errorf("%w: unexpected nonce length", ErrEnvelopeInvalid)
	}
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return nil, fmt.Errorf("%w: gcm open failed", ErrEnvelopeInvalid)
	}
	return plaintext, nil
}
