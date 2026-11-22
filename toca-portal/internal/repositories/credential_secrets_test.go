package repositories

import "testing"

func TestCredentialEncryptionRoundTrip(t *testing.T) {
	t.Setenv(portalCredentialsKeyEnv, "local-development-key")
	ciphertext, err := encryptCredential("secret-value")
	if err != nil {
		t.Fatalf("encrypt credential: %v", err)
	}
	if ciphertext == "secret-value" || ciphertext == "" {
		t.Fatalf("credential should not be stored as plaintext: %q", ciphertext)
	}
	plaintext, err := decryptCredential(ciphertext)
	if err != nil {
		t.Fatalf("decrypt credential: %v", err)
	}
	if plaintext != "secret-value" {
		t.Fatalf("unexpected decrypted value %q", plaintext)
	}
}

func TestFeedURLFromTokenUsesConfiguredBase(t *testing.T) {
	t.Setenv("FEED_BASE_URL", "https://portal.example/")
	if got := feedURLFromToken("token-1"); got != "https://portal.example/api/v1/portals/feed/token-1" {
		t.Fatalf("unexpected feed URL %q", got)
	}
}

func TestCredentialEncryptionDisabledWithoutKey(t *testing.T) {
	t.Setenv(portalCredentialsKeyEnv, "")
	ciphertext, err := encryptCredential("secret-value")
	if err != nil {
		t.Fatalf("encrypt without key: %v", err)
	}
	if ciphertext != "" {
		t.Fatalf("expected no ciphertext without configured key, got %q", ciphertext)
	}
}
