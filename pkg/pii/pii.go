// Package pii provides PII (Personally Identifiable Information) detection,
// classification, and masking helpers for LGPD-aware logging, AI pipelines,
// and audit trails.
package pii

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"sync"
)

// Kind enumerates the supported PII categories.
type Kind string

const (
	KindEmail       Kind = "email"
	KindCPF         Kind = "cpf"
	KindCNPJ        Kind = "cnpj"
	KindPhone       Kind = "phone"
	KindName        Kind = "name"
	KindAddress     Kind = "address"
	KindDocument    Kind = "document"
	KindRG          Kind = "rg"
	KindPIX         Kind = "pix"
	KindBankAccount Kind = "bank_account"
	KindBirthDate   Kind = "birth_date"
	KindIncome      Kind = "income"
	KindScore       Kind = "score"
	KindSecret      Kind = "secret"
)

var (
	productionMode     bool
	productionModeOnce sync.Once
)

func isProduction() bool {
	productionModeOnce.Do(func() {
		env := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
		mode := strings.ToLower(strings.TrimSpace(os.Getenv("APP_MODE")))
		productionMode = env == "production" || env == "prod" || mode == "release"
	})
	return productionMode
}

// SetProductionMode forces the env-based decision (mostly for tests that
// want to assert masking on/off behavior).
func SetProductionMode(on bool) {
	productionMode = on
	productionModeOnce.Do(func() {})
}

// MaskForLog returns a deep copy of v with every `pii:"<kind>"` tagged
// field replaced by its masked representation in production mode.
func MaskForLog(v any) any {
	if v == nil {
		return nil
	}
	if !isProduction() {
		return v
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() {
		return v
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	clone := reflect.New(rv.Type()).Interface()
	if err := json.Unmarshal(raw, clone); err != nil {
		return v
	}
	maskFields(reflect.ValueOf(clone).Elem())
	return reflect.ValueOf(clone).Elem().Interface()
}

func maskFields(v reflect.Value) {
	switch v.Kind() {
	case reflect.Pointer:
		if !v.IsNil() {
			maskFields(v.Elem())
		}
	case reflect.Struct:
		t := v.Type()
		for i := 0; i < t.NumField(); i++ {
			field := t.Field(i)
			if !field.IsExported() {
				continue
			}
			tag := field.Tag.Get("pii")
			fv := v.Field(i)
			if tag != "" {
				maskValue(Kind(tag), fv)
				continue
			}
			maskFields(fv)
		}
	case reflect.Slice, reflect.Array:
		for i := 0; i < v.Len(); i++ {
			maskFields(v.Index(i))
		}
	case reflect.Map:
		// Map values are handled dynamically by MaskAnyStrict.
	}
}

func maskValue(k Kind, v reflect.Value) {
	if !v.CanSet() {
		return
	}
	if v.Kind() != reflect.String {
		return
	}
	v.SetString(MaskString(k, v.String()))
}

// MaskString returns a deterministic irreversible masked representation of s
// for the given PII kind. Empty input always returns "".
func MaskString(k Kind, s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	switch k {
	case KindEmail:
		return maskEmail(s)
	case KindCPF, KindCNPJ, KindDocument:
		return maskDocument(s)
	case KindPhone:
		return maskPhone(s)
	case KindName:
		return maskName(s)
	case KindAddress:
		return "<address-redacted>"
	case KindRG:
		return maskTail(stripNonAlnum(s), 2, "***")
	case KindPIX:
		return maskPix(s)
	case KindBankAccount:
		return maskAccount(s)
	case KindBirthDate:
		return maskBirthDate(s)
	case KindIncome:
		return "R$ ••••"
	case KindScore:
		return "***"
	case KindSecret:
		return redactSecretURLOrToken(s)
	default:
		return "<redacted>"
	}
}

func maskEmail(s string) string {
	at := strings.Index(s, "@")
	if at < 1 {
		return "<redacted>"
	}
	local := []rune(s[:at])
	domain := s[at:]
	if len(local) <= 2 {
		return string(local[0]) + "***" + domain
	}
	return string(local[0]) + "***" + string(local[len(local)-1]) + domain
}

func maskDocument(s string) string {
	digits := stripNonDigits(s)
	if len(digits) <= 4 {
		return "***"
	}
	return "***" + digits[len(digits)-4:]
}

func maskPhone(s string) string {
	digits := stripNonDigits(s)
	if len(digits) <= 4 {
		return "***"
	}
	return "***" + digits[len(digits)-4:]
}

func maskName(s string) string {
	parts := strings.Fields(s)
	if len(parts) == 0 {
		return ""
	}
	if len(parts) == 1 {
		runes := []rune(parts[0])
		if len(runes) <= 1 {
			return parts[0]
		}
		return string(runes[0]) + "***"
	}
	first := []rune(parts[0])
	last := []rune(parts[len(parts)-1])
	if len(last) > 0 {
		return string(first[0]) + "*** " + string(last[0]) + "***"
	}
	return string(first[0]) + "***"
}

func maskPix(s string) string {
	if strings.Contains(s, "@") {
		return maskEmail(s)
	}
	return maskTail([]rune(s), 4, "••••")
}

func maskAccount(s string) string {
	digits := stripNonDigits(s)
	if digits == "" {
		return maskTail([]rune(s), 4, "••••")
	}
	return maskTail([]rune(digits), 4, "••••")
}

func maskBirthDate(s string) string {
	// Keep birth year only when recognizable as DD/MM/YYYY or YYYY-MM-DD.
	if len(s) == 10 && s[2] == '/' && s[5] == '/' {
		return "**/**/" + s[6:]
	}
	if len(s) >= 10 && s[4] == '-' && s[7] == '-' {
		return "**/**/" + s[:4]
	}
	return "<birth-date-redacted>"
}

func maskTail(runes []rune, keep int, prefix string) string {
	if len(runes) <= keep {
		return "****"
	}
	return prefix + string(runes[len(runes)-keep:])
}

func redactSecretURLOrToken(s string) string {
	if strings.Contains(s, "://") {
		if idx := strings.IndexByte(s, '?'); idx > 0 {
			return s[:idx] + "?[credenciais removidas]"
		}
	}
	return "<redacted>"
}

func stripNonDigits(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func stripNonAlnum(s string) []rune {
	out := make([]rune, 0, len(s))
	for _, r := range s {
		if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
			out = append(out, r)
		}
	}
	return out
}
