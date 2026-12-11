package clients

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	brPhoneStrip            = regexp.MustCompile(`[^0-9]`)
	errInvalidPhoneForClient = errors.New("invalid recipient phone")
)

// NormalizeBrazilianPhone aceita variações comuns de telefones brasileiros e
// devolve E.164 sem '+' (ex.: +55 11 99999-9999 -> 5511999999999).
func NormalizeBrazilianPhone(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", fmt.Errorf("%w: empty phone", errInvalidPhoneForClient)
	}
	digits := brPhoneStrip.ReplaceAllString(raw, "")
	switch len(digits) {
	case 13, 12:
		if !strings.HasPrefix(digits, "55") {
			return "", fmt.Errorf("%w: %d-digit phone without 55 prefix: %s", errInvalidPhoneForClient, len(digits), raw)
		}
		return digits, nil
	case 11, 10:
		return "55" + digits, nil
	default:
		return "", fmt.Errorf("%w: unexpected length %d for phone %q", errInvalidPhoneForClient, len(digits), raw)
	}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "...(truncated)"
}
