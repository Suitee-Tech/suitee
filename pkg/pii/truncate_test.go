package pii

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestTruncateSafe(t *testing.T) {
	t.Run("preserves valid UTF-8 on multi-byte runes", func(t *testing.T) {
		in := "Apartamento São João com área gourmet e churrasqueira"
		out := TruncateSafe(in, 16)
		if !utf8.ValidString(out) {
			t.Fatalf("invalid utf-8 output: %q", out)
		}
		if got := utf8.RuneCountInString(out); got != 16 {
			t.Fatalf("expected 16 runes, got %d (%q)", got, out)
		}
	})

	t.Run("backs up before incomplete PII marker", func(t *testing.T) {
		in := "Cliente «PII:CPF:1» enviou contrato"
		// "Cliente «PII:CPF:1»" has 19 runes; cutting at 14 lands inside "«PII:CPF:1»".
		out := TruncateSafe(in, 14)
		if out != "Cliente " {
			t.Fatalf("expected clean cut before PII marker, got %q", out)
		}
		// Cutting before partial "«P" also backs up cleanly.
		outPartial := TruncateSafe(in, 10)
		if outPartial != "Cliente " {
			t.Fatalf("expected clean cut before partial marker, got %q", outPartial)
		}
		// Cutting after complete marker keeps the marker intact.
		outAfter := TruncateSafe(in, 20)
		if !strings.HasPrefix(outAfter, "Cliente «PII:CPF:1»") {
			t.Fatalf("expected intact marker, got %q", outAfter)
		}
	})

	t.Run("strips invalid UTF-8 sequences before truncating", func(t *testing.T) {
		in := "Olá\xff\xfe mundo"
		out := TruncateSafe(in, 5)
		if !utf8.ValidString(out) {
			t.Fatalf("expected valid UTF-8, got %q", out)
		}
	})
}
