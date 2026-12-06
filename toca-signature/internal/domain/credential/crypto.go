package credential

import (
	"errors"
	"fmt"

	pkgcrypto "github.com/oginoino/toca/pkg/crypto"
)

// Envelope criptográfico das credenciais em repouso (P1-14):
// AES-256-GCM com chave de aplicação (CLICKSIGN_CREDENTIALS_ENC_KEY),
// delegando para pkg/crypto para evitar duplicação.
var (
	// ErrCredentialCryptoKeyMissing marca ambiente sem a chave de
	// criptografia — tenant com credencial persistida fica fail-closed.
	ErrCredentialCryptoKeyMissing = errors.New("CLICKSIGN_CREDENTIALS_ENC_KEY not configured")
	// ErrCredentialCryptoInvalid marca segredo corrompido/versão desconhecida.
	ErrCredentialCryptoInvalid = errors.New("clicksign credential ciphertext is invalid")
)

// KeyFromHex converte a chave do ambiente (64 hex = 32 bytes) em material
// para AES-256. Vazia/curta → erro tipado.
func KeyFromHex(raw string) ([]byte, error) {
	key, err := pkgcrypto.KeyFromHex(raw)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCredentialCryptoKeyMissing, err)
	}
	return key, nil
}

// Encrypt cifra um segredo com AES-GCM e devolve o envelope textual.
func Encrypt(key []byte, plaintext string) (string, error) {
	out, err := pkgcrypto.Encrypt(key, plaintext)
	if err != nil {
		if errors.Is(err, pkgcrypto.ErrKeyInvalid) {
			return "", fmt.Errorf("%w: %v", ErrCredentialCryptoKeyMissing, err)
		}
		return "", err
	}
	return out, nil
}

// Decrypt abre o envelope textual de volta ao segredo original.
func Decrypt(key []byte, envelope string) (string, error) {
	out, err := pkgcrypto.Decrypt(key, envelope)
	if err != nil {
		switch {
		case errors.Is(err, pkgcrypto.ErrEnvelopeInvalid):
			return "", fmt.Errorf("%w: %v", ErrCredentialCryptoInvalid, err)
		case errors.Is(err, pkgcrypto.ErrKeyInvalid):
			return "", fmt.Errorf("%w: %v", ErrCredentialCryptoKeyMissing, err)
		default:
			return "", err
		}
	}
	return out, nil
}
