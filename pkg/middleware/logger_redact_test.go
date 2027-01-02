package middleware

import "testing"

func TestRedactSensitivePath(t *testing.T) {
	got := RedactSensitivePath("/webhooks/payment/whk_abcdefghijklmnopqrstuvwxyz123456", "")
	want := "/webhooks/payment/whk_***123456"
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}

	gotQ := RedactSensitivePath("/webhooks/payment/whk_abcdefghijklmnopqrstuvwxyz123456", "webhookSecret=topsecret&data.id=123")
	if gotQ == "" || !containsAll(gotQ, []string{"whk_***123456", "REDACTED", "data.id=123"}) || containsAny(gotQ, []string{"abcdef", "topsecret"}) {
		t.Fatalf("unexpected redacted path+query: %q", gotQ)
	}

	if plain := RedactSensitivePath("/api/v1/charges", ""); plain != "/api/v1/charges" {
		t.Fatalf("non-webhook path altered: %q", plain)
	}
}

func containsAll(s string, subs []string) bool {
	for _, sub := range subs {
		if !containsStr(s, sub) {
			return false
		}
	}
	return true
}

func containsAny(s string, subs []string) bool {
	for _, sub := range subs {
		if containsStr(s, sub) {
			return true
		}
	}
	return false
}

func containsStr(s, sub string) bool {
	return len(sub) == 0 || indexOf(s, sub) >= 0
}

func indexOf(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
