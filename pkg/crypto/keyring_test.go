package crypto

import (
	"errors"
	"strings"
	"testing"
)

func TestKeyringV2RoundTripAndAADBinding(t *testing.T) {
	k1 := strings.Repeat("11", 32)
	k2 := strings.Repeat("22", 32)
	kr, err := ParseKeyring(k2, 2, "1:"+k1)
	if err != nil {
		t.Fatalf("ParseKeyring: %v", err)
	}

	aadA := []byte("tenant-a|cfg-1|asaas|production|api_key")
	aadB := []byte("tenant-b|cfg-1|asaas|production|api_key")
	aadCol := []byte("tenant-a|cfg-1|asaas|production|webhook_secret")

	env2, ver, err := kr.EncryptString(aadA, "sk_live_secret")
	if err != nil {
		t.Fatalf("EncryptString: %v", err)
	}
	if ver != 2 || !strings.HasPrefix(env2, "v2:2:") || strings.Contains(env2, "sk_live_secret") {
		t.Fatalf("unexpected v2 envelope: ver=%d env=%q", ver, env2)
	}

	plain, gotVer, err := kr.DecryptString(aadA, env2)
	if err != nil || plain != "sk_live_secret" || gotVer != 2 {
		t.Fatalf("DecryptString = (%q, %d, %v)", plain, gotVer, err)
	}

	// Cross-tenant and cross-column ciphertext swaps must fail GCM open.
	if _, _, err := kr.DecryptString(aadB, env2); !errors.Is(err, ErrEnvelopeInvalid) {
		t.Fatalf("cross-tenant AAD mismatch err = %v, want ErrEnvelopeInvalid", err)
	}
	if _, _, err := kr.DecryptString(aadCol, env2); !errors.Is(err, ErrEnvelopeInvalid) {
		t.Fatalf("cross-column AAD mismatch err = %v, want ErrEnvelopeInvalid", err)
	}

	// Decrypt older key_version=1 envelope while active key is version 2.
	key1Bytes, _ := KeyFromHex(k1)
	env1, err := EncryptWithAAD(key1Bytes, 1, aadA, "old_secret")
	if err != nil {
		t.Fatalf("EncryptWithAAD v1: %v", err)
	}
	plain1, gotVer1, err := kr.DecryptString(aadA, env1)
	if err != nil || plain1 != "old_secret" || gotVer1 != 1 {
		t.Fatalf("DecryptString rotated = (%q, %d, %v)", plain1, gotVer1, err)
	}

	// Removing retired key fails closed with ErrKeyInvalid.
	krOnly2, err := ParseKeyring(k2, 2, "")
	if err != nil {
		t.Fatalf("ParseKeyring only 2: %v", err)
	}
	if _, _, err := krOnly2.DecryptString(aadA, env1); !errors.Is(err, ErrKeyInvalid) {
		t.Fatalf("missing key version err = %v, want ErrKeyInvalid", err)
	}
}
