package pii

import (
	"strings"
	"unicode/utf8"
)

// TruncateSafe trims s to at most maxRunes Unicode code points on valid UTF-8
// boundaries and avoids slicing inside an active «PII:...» placeholder token.
func TruncateSafe(s string, maxRunes int) string {
	s = strings.ToValidUTF8(s, "")
	if maxRunes <= 0 || s == "" {
		return ""
	}
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}

	cut := len(s)
	count := 0
	for i := range s {
		if count == maxRunes {
			cut = i
			break
		}
		count++
	}

	prefix := s[:cut]
	// Never emit a half-truncated «PII:...» token: if the prefix ends inside an
	// unclosed guillemet marker (either full "«PII:..." prefix or partial "«PII"
	// prefix), back up to before '«'.
	if openIdx := strings.LastIndex(prefix, "«"); openIdx >= 0 {
		closeIdx := strings.LastIndex(prefix, "»")
		if closeIdx < openIdx {
			tail := s[openIdx:]
			if strings.HasPrefix(tail, "«PII:") || strings.HasPrefix("«PII:", prefix[openIdx:]) {
				cut = openIdx
			}
		}
	}
	return s[:cut]
}
