package repositories

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"strings"
)

const portalCredentialsKeyEnv = "PORTAL_CREDENTIALS_KEY"

func credentialKey() []byte {
	secret := strings.TrimSpace(os.Getenv(portalCredentialsKeyEnv))
	if secret == "" {
		return nil
	}
	hash := sha256.Sum256([]byte(secret))
	return hash[:]
}

func credentialHash(value string) string {
	hash := sha256.Sum256([]byte(value))
	return hex.EncodeToString(hash[:])
}

func feedURLFromToken(token string) string {
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("FEED_BASE_URL")), "/")
	if base == "" {
		base = "http://localhost:8080"
	}
	if strings.TrimSpace(token) == "" {
		return ""
	}
	return base + "/api/v1/portals/feed/" + token
}

func encryptCredential(value string) (string, error) {
	key := credentialKey()
	if len(key) == 0 {
		return "", nil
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
	ciphertext := gcm.Seal(nonce, nonce, []byte(value), nil)
	return base64.RawStdEncoding.EncodeToString(ciphertext), nil
}

func decryptCredential(value string) (string, error) {
	key := credentialKey()
	if len(key) == 0 {
		return "", fmt.Errorf("%s is not configured", portalCredentialsKeyEnv)
	}
	encoded, err := base64.RawStdEncoding.DecodeString(value)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(encoded) < gcm.NonceSize() {
		return "", fmt.Errorf("encrypted credential is truncated")
	}
	nonce, ciphertext := encoded[:gcm.NonceSize()], encoded[gcm.NonceSize():]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		return "", err
	}
	return string(plaintext), nil
}
