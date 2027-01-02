package services

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestSanitizeWebhookPayload_StripsPIIAndSecrets(t *testing.T) {
	raw := []byte(`{
		"id": "evt_123",
		"event": "PAYMENT_RECEIVED",
		"customer": {"cpf": "123.456.789-01", "email": "alice@example.com", "phone": "+5511999990000"},
		"headers": {"asaas-access-token": "$aact_secret_token"},
		"payment": {
			"id": "pay_456",
			"externalReference": "chg-1",
			"value": 1500.50,
			"billingType": "PIX",
			"status": "RECEIVED",
			"description": "CPF 123.456.789-01 token sk_live_ABCDEF123456 whk_xyz123456"
		},
		"metadata": {"charge_id": "chg-1", "extra_secret": "sk_live_MUST_DROP"}
	}`)

	out := SanitizeWebhookPayload("asaas", raw)
	if len(out) > maxSanitizedPayloadBytes {
		t.Fatalf("expected <= %d bytes, got %d", maxSanitizedPayloadBytes, len(out))
	}
	if !json.Valid(out) {
		t.Fatalf("expected valid JSON, got %q", string(out))
	}
	s := string(out)
	for _, forbidden := range []string{"123.456.789-01", "alice@example.com", "+5511999990000", "$aact_secret_token", "sk_live_", "whk_xyz", "MUST_DROP"} {
		if strings.Contains(s, forbidden) {
			t.Fatalf("sanitized payload leaked %q: %s", forbidden, s)
		}
	}
	if !strings.Contains(s, "evt_123") || !strings.Contains(s, "pay_456") || !strings.Contains(s, "chg-1") {
		t.Fatalf("expected structural IDs preserved, got %s", s)
	}
}

func TestSanitizeWebhookPayload_AlwaysValidJSONUnder4KB(t *testing.T) {
	huge := append([]byte(`{"id":"evt_big","event":"PAYMENT_RECEIVED","blob":"`), bytes.Repeat([]byte("x"), 20000)...)
	huge = append(huge, []byte(`"}`)...)
	out := SanitizeWebhookPayload("stripe", huge)
	if len(out) > maxSanitizedPayloadBytes || !json.Valid(out) {
		t.Fatalf("expected valid JSON <= 4096 bytes, got len=%d valid=%v", len(out), json.Valid(out))
	}

	nonJSON := SanitizeWebhookPayload("generic", []byte("not json at all <<<"))
	if len(nonJSON) > maxSanitizedPayloadBytes || !json.Valid(nonJSON) {
		t.Fatalf("expected valid JSON for non-JSON input, got %s", string(nonJSON))
	}
}

func TestSanitizeWebhookError_MasksSecretsAndDocs(t *testing.T) {
	msg := SanitizeWebhookError("failed for cpf 123.456.789-01 bearer eyJhbGciOi.payload.sig whk_secretkey123")
	for _, forbidden := range []string{"123.456.789-01", "eyJhbGciOi", "whk_secretkey123"} {
		if strings.Contains(msg, forbidden) {
			t.Fatalf("error string leaked %q: %s", forbidden, msg)
		}
	}
}
