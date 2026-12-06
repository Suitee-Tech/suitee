package crypto

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

func TestEncryptDecryptRoundTrip(t *testing.T) {
	key, err := KeyFromHex(strings.Repeat("ab", 32))
	if err != nil {
		t.Fatalf("KeyFromHex: %v", err)
	}
	secret := "123.456.789-00|sigilo-🚀"
	env, err := Encrypt(key, secret)
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}
	if !strings.HasPrefix(env, "v1:") || strings.Contains(env, secret) {
		t.Fatalf("unexpected envelope: %q", env)
	}
	got, err := Decrypt(key, env)
	if err != nil {
		t.Fatalf("Decrypt: %v", err)
	}
	if got != secret {
		t.Fatalf("Decrypt = %q, want %q", got, secret)
	}
}

func TestDecryptRejectsTamperedOrWrongKey(t *testing.T) {
	key1, _ := KeyFromHex(strings.Repeat("11", 32))
	key2, _ := KeyFromHex(strings.Repeat("22", 32))

	env, err := Encrypt(key1, "segredo")
	if err != nil {
		t.Fatalf("Encrypt: %v", err)
	}

	if _, err := Decrypt(key2, env); !errors.Is(err, ErrEnvelopeInvalid) {
		t.Fatalf("wrong key err = %v, want ErrEnvelopeInvalid", err)
	}
	if _, err := Decrypt(key1, env[:len(env)-2]+"!!"); !errors.Is(err, ErrEnvelopeInvalid) {
		t.Fatalf("tampered err = %v, want ErrEnvelopeInvalid", err)
	}
	if _, err := Decrypt(key1, "v2:a:b"); !errors.Is(err, ErrEnvelopeInvalid) {
		t.Fatalf("unsupported version err = %v, want ErrEnvelopeInvalid", err)
	}
}

func TestKeyValidationAndDerivation(t *testing.T) {
	if _, err := KeyFromHex(""); !errors.Is(err, ErrKeyInvalid) {
		t.Fatalf("empty key err = %v", err)
	}
	if _, err := KeyFromHex("abcd"); !errors.Is(err, ErrKeyInvalid) {
		t.Fatalf("short key err = %v", err)
	}

	k, err := NewRandomKey()
	if err != nil || len(k) != KeySizeBytes {
		t.Fatalf("NewRandomKey = len %d, err %v", len(k), err)
	}

	d1, err := DeriveKey(k, "tenant-a:conv-1")
	if err != nil {
		t.Fatalf("DeriveKey d1: %v", err)
	}
	d2, err := DeriveKey(k, "tenant-a:conv-2")
	if err != nil {
		t.Fatalf("DeriveKey d2: %v", err)
	}
	if len(d1) != KeySizeBytes || bytes.Equal(d1, d2) {
		t.Fatalf("derived keys must be 32 bytes and domain-separated")
	}
}
