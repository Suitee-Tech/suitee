package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// EnvelopeVersionV2 is the versioned AES-256-GCM envelope that embeds the
// keyring key_version and binds ciphertext to explicit Additional Authenticated
// Data (AAD), preventing cross-tenant or cross-column ciphertext swapping.
// Format: "v2:<key_version>:<nonce_b64>:<ciphertext_b64>".
const EnvelopeVersionV2 = "v2"

// Keyring holds an active encryption key version and optional retired versions
// for zero-downtime key rotation.
type Keyring struct {
	ActiveVersion int
	Keys          map[int][]byte
}

// ParseKeyring builds a Keyring from the active hex key + active version and an
// optional comma-separated keyring string ("1:<hex64>,2:<hex64>").
func ParseKeyring(activeKeyHex string, activeVersion int, keyringRaw string) (*Keyring, error) {
	if activeVersion < 1 {
		activeVersion = 1
	}
	keys := make(map[int][]byte)
	if raw := strings.TrimSpace(keyringRaw); raw != "" {
		for _, item := range strings.Split(raw, ",") {
			item = strings.TrimSpace(item)
			if item == "" {
				continue
			}
			verStr, hexKey, ok := strings.Cut(item, ":")
			if !ok {
				return nil, fmt.Errorf("%w: keyring entry must be version:hex", ErrKeyInvalid)
			}
			ver, err := strconv.Atoi(strings.TrimSpace(verStr))
			if err != nil || ver < 1 {
				return nil, fmt.Errorf("%w: invalid keyring version %q", ErrKeyInvalid, verStr)
			}
			k, err := KeyFromHex(hexKey)
			if err != nil {
				return nil, fmt.Errorf("%w: version %d: %v", ErrKeyInvalid, ver, err)
			}
			keys[ver] = k
		}
	}
	if strings.TrimSpace(activeKeyHex) != "" {
		active, err := KeyFromHex(activeKeyHex)
		if err != nil {
			return nil, err
		}
		keys[activeVersion] = active
	}
	if _, ok := keys[activeVersion]; !ok {
		return nil, fmt.Errorf("%w: active key version %d not present", ErrKeyInvalid, activeVersion)
	}
	return &Keyring{
		ActiveVersion: activeVersion,
		Keys:          keys,
	}, nil
}

// EncryptString encrypts plaintext with the active key version and AAD.
func (kr *Keyring) EncryptString(aad []byte, plaintext string) (string, int, error) {
	if kr == nil {
		return "", 0, ErrKeyInvalid
	}
	key, ok := kr.Keys[kr.ActiveVersion]
	if !ok {
		return "", 0, fmt.Errorf("%w: active version %d missing", ErrKeyInvalid, kr.ActiveVersion)
	}
	env, err := EncryptWithAAD(key, kr.ActiveVersion, aad, plaintext)
	if err != nil {
		return "", 0, err
	}
	return env, kr.ActiveVersion, nil
}

// DecryptString decrypts a v2 envelope using the key version embedded in the
// header and verifies AAD. Returns plaintext and the key version used.
func (kr *Keyring) DecryptString(aad []byte, envelope string) (string, int, error) {
	if kr == nil {
		return "", 0, ErrKeyInvalid
	}
	ver, err := EnvelopeKeyVersion(envelope)
	if err != nil {
		return "", 0, err
	}
	key, ok := kr.Keys[ver]
	if !ok {
		return "", 0, fmt.Errorf("%w: key version %d not loaded in keyring", ErrKeyInvalid, ver)
	}
	plain, parsedVer, err := DecryptWithAAD(key, aad, envelope)
	if err != nil {
		return "", 0, err
	}
	return plain, parsedVer, nil
}

// EnvelopeKeyVersion extracts the integer key_version from a v2 envelope
// without attempting decryption.
func EnvelopeKeyVersion(envelope string) (int, error) {
	parts := strings.Split(envelope, ":")
	if len(parts) != 4 || parts[0] != EnvelopeVersionV2 {
		return 0, fmt.Errorf("%w: unsupported v2 envelope", ErrEnvelopeInvalid)
	}
	ver, err := strconv.Atoi(parts[1])
	if err != nil || ver < 1 {
		return 0, fmt.Errorf("%w: invalid envelope key version", ErrEnvelopeInvalid)
	}
	return ver, nil
}

// EncryptWithAAD encrypts plaintext with AES-256-GCM bound to AAD and formats
// the result as "v2:<key_version>:<nonce_b64>:<ciphertext_b64>".
func EncryptWithAAD(key []byte, keyVersion int, aad []byte, plaintext string) (string, error) {
	if keyVersion < 1 {
		return "", fmt.Errorf("%w: key_version must be >= 1", ErrKeyInvalid)
	}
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
	ciphertext := gcm.Seal(nil, nonce, []byte(plaintext), aad)
	return EnvelopeVersionV2 + ":" +
		strconv.Itoa(keyVersion) + ":" +
		base64.StdEncoding.EncodeToString(nonce) + ":" +
		base64.StdEncoding.EncodeToString(ciphertext), nil
}

// DecryptWithAAD decrypts a v2 envelope and enforces exact AAD match.
func DecryptWithAAD(key []byte, aad []byte, envelope string) (string, int, error) {
	parts := strings.Split(envelope, ":")
	if len(parts) != 4 || parts[0] != EnvelopeVersionV2 {
		return "", 0, fmt.Errorf("%w: unsupported v2 envelope", ErrEnvelopeInvalid)
	}
	ver, err := strconv.Atoi(parts[1])
	if err != nil || ver < 1 {
		return "", 0, fmt.Errorf("%w: invalid key version", ErrEnvelopeInvalid)
	}
	nonce, err := base64.StdEncoding.DecodeString(parts[2])
	if err != nil {
		return "", 0, fmt.Errorf("%w: bad nonce", ErrEnvelopeInvalid)
	}
	ciphertext, err := base64.StdEncoding.DecodeString(parts[3])
	if err != nil {
		return "", 0, fmt.Errorf("%w: bad ciphertext", ErrEnvelopeInvalid)
	}
	if len(key) != KeySizeBytes {
		return "", 0, fmt.Errorf("%w: key must be 32 bytes", ErrKeyInvalid)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", 0, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", 0, err
	}
	if len(nonce) != gcm.NonceSize() {
		return "", 0, fmt.Errorf("%w: unexpected nonce length", ErrEnvelopeInvalid)
	}
	plaintext, err := gcm.Open(nil, nonce, ciphertext, aad)
	if err != nil {
		return "", 0, fmt.Errorf("%w: gcm open failed", ErrEnvelopeInvalid)
	}
	return string(plaintext), ver, nil
}
