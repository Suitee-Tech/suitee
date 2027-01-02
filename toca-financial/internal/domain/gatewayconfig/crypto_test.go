package gatewayconfig

import (
	"errors"
	"strings"
	"testing"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
)

func TestCipherAADIsolationAndHelpers(t *testing.T) {
	kr, err := pkgcrypto.ParseKeyring(strings.Repeat("aa", 32), 1, "")
	if err != nil {
		t.Fatalf("ParseKeyring: %v", err)
	}
	cipher, err := NewCipher(kr)
	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}

	enc, ver, err := cipher.EncryptField("t1", "c1", "asaas", EnvProduction, FieldAPIKey, "$aact_prod_1234")
	if err != nil || ver != 1 {
		t.Fatalf("EncryptField: ver=%d err=%v", ver, err)
	}
	got, _, err := cipher.DecryptField("t1", "c1", "asaas", EnvProduction, FieldAPIKey, enc)
	if err != nil || got != "$aact_prod_1234" {
		t.Fatalf("DecryptField: got=%q err=%v", got, err)
	}
	// Wrong tenant / env / field must fail closed.
	if _, _, err := cipher.DecryptField("t2", "c1", "asaas", EnvProduction, FieldAPIKey, enc); !errors.Is(err, ErrCryptoEnvelopeInvalid) {
		t.Fatalf("expected ErrCryptoEnvelopeInvalid on tenant swap, got %v", err)
	}
	if _, _, err := cipher.DecryptField("t1", "c1", "asaas", EnvSandbox, FieldAPIKey, enc); !errors.Is(err, ErrCryptoEnvelopeInvalid) {
		t.Fatalf("expected ErrCryptoEnvelopeInvalid on env swap, got %v", err)
	}
	if _, _, err := cipher.DecryptField("t1", "c1", "asaas", EnvProduction, FieldWebhookSecret, enc); !errors.Is(err, ErrCryptoEnvelopeInvalid) {
		t.Fatalf("expected ErrCryptoEnvelopeInvalid on field swap, got %v", err)
	}

	whk, err := GenerateWebhookKey()
	if err != nil || !strings.HasPrefix(whk, "whk_") || len(whk) < 32 {
		t.Fatalf("unexpected webhook key: %q err=%v", whk, err)
	}
	if len(HashWebhookKey(whk)) != 64 {
		t.Fatalf("expected 64-char sha256 hex digest")
	}

	pepper, err := cipher.DeriveDocPepper()
	if err != nil {
		t.Fatalf("DeriveDocPepper: %v", err)
	}
	h1, err := HashDocument(pepper, "123.456.789-00")
	h2, err2 := HashDocument(pepper, "12345678900")
	if err != nil || err2 != nil || h1 != h2 || len(h1) != 64 {
		t.Fatalf("HashDocument inconsistent: %q vs %q (%v, %v)", h1, h2, err, err2)
	}
}
