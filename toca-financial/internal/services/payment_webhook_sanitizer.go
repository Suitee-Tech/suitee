package services

import (
	"encoding/json"
	"regexp"
	"strings"
)

const maxSanitizedPayloadBytes = 4096

var (
	secretTokenRE = regexp.MustCompile(`(?i)(whk_[A-Za-z0-9_-]+|sk_(live|test)_[A-Za-z0-9_-]+|pk_(live|test)_[A-Za-z0-9_-]+|APP_USR-[A-Za-z0-9_-]+|\$aact_[A-Za-z0-9_=-]+|Bearer\s+[A-Za-z0-9._-]+|Basic\s+[A-Za-z0-9+/=]+|access_token=[^\s&]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)`)
	cpfCnpjRawRE  = regexp.MustCompile(`\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}\b`)
)

// allowedWebhookTopKeys defines the strict allowlist of non-PII structural
// keys retained in financial.payment_webhook_events.payload_sanitized.
var allowedWebhookTopKeys = map[string]struct{}{
	"id":                 {},
	"event":              {},
	"event_type":         {},
	"type":               {},
	"action":             {},
	"topic":              {},
	"status":             {},
	"dateCreated":        {},
	"date_created":       {},
	"created":            {},
	"created_at":         {},
	"api_version":        {},
	"livemode":           {},
	"devMode":            {},
	"charge_id":          {},
	"external_id":        {},
	"external_reference": {},
	"externalReference":  {},
	"amount_cents":       {},
	"value":              {},
	"netValue":           {},
	"billingType":        {},
	"paymentDate":        {},
	"confirmedDate":      {},
	"clientPaymentDate":  {},
	"dueDate":            {},
	"payment_method":     {},
	"simulated":          {},
	"is_simulated":       {},
}

// allowedWebhookNestedKeys retains strictly structural identifiers/amounts
// inside nested provider envelopes (payment, data, object).
var allowedWebhookNestedKeys = map[string]struct{}{
	"id":                 {},
	"type":               {},
	"object":             {},
	"status":             {},
	"externalReference":  {},
	"external_reference": {},
	"billingType":        {},
	"value":              {},
	"netValue":           {},
	"amount":             {},
	"amount_total":       {},
	"amount_received":    {},
	"currency":           {},
	"payment_status":     {},
	"payment_method":     {},
	"charge_id":          {},
	"payment_intent":     {},
	"order":              {},
	"dueDate":            {},
	"paymentDate":        {},
	"confirmedDate":      {},
	"created":            {},
	"created_at":         {},
	"paid_at":            {},
	"livemode":           {},
	"fee":                         {},
	"net":                         {},
	"refundedValue":               {},
	"amount_refunded":             {},
	"transaction_amount":          {},
	"transaction_amount_refunded": {},
	"transactionReceiptUrl":       {},
	"invoiceUrl":                  {},
	"receipt_url":                 {},
	"hosted_invoice_url":          {},
	"failure_reason":              {},
	"code":                        {},
}

// SanitizeWebhookPayload builds a strict allowlist JSON object (never PII,
// headers, tokens, or raw card/bank payloads) guaranteed to be valid JSON and
// <= 4096 bytes so Postgres octet_length(payload_sanitized::text) <= 4096 never
// rejects an audit insert.
func SanitizeWebhookPayload(provider string, raw []byte) []byte {
	provider = strings.ToLower(strings.TrimSpace(provider))
	if provider == "" {
		provider = "unknown"
	}

	var parsed map[string]any
	if len(raw) == 0 || json.Unmarshal(raw, &parsed) != nil || parsed == nil {
		out, _ := json.Marshal(map[string]any{
			"_non_json": true,
			"provider":  provider,
			"bytes":     len(raw),
		})
		return ensureMaxJSONBytes(out, provider, len(raw))
	}

	clean := make(map[string]any)
	clean["provider"] = provider

	for k, v := range parsed {
		if _, ok := allowedWebhookTopKeys[k]; ok {
			if sv := sanitizeScalar(v); sv != nil {
				clean[k] = sv
			}
			continue
		}
		if k == "payment" || k == "data" || k == "object" {
			if nested, ok := v.(map[string]any); ok {
				if cn := filterNested(nested, 0); len(cn) > 0 {
					clean[k] = cn
				}
			}
		}
	}

	if md, ok := parsed["metadata"].(map[string]any); ok {
		if cid, ok := md["charge_id"].(string); ok && strings.TrimSpace(cid) != "" {
			clean["metadata"] = map[string]any{"charge_id": truncateString(strings.TrimSpace(cid), 128)}
		}
	}

	out, err := json.Marshal(clean)
	if err != nil {
		fallback, _ := json.Marshal(map[string]any{"_marshal_error": true, "provider": provider, "bytes": len(raw)})
		return ensureMaxJSONBytes(fallback, provider, len(raw))
	}
	return ensureMaxJSONBytes(out, provider, len(raw))
}

func filterNested(in map[string]any, depth int) map[string]any {
	if depth > 2 {
		return nil
	}
	out := make(map[string]any)
	for k, v := range in {
		if _, ok := allowedWebhookNestedKeys[k]; ok {
			if sv := sanitizeScalar(v); sv != nil {
				out[k] = sv
			}
			continue
		}
		if (k == "object" || k == "payment" || k == "metadata") && depth < 2 {
			if sub, ok := v.(map[string]any); ok {
				if k == "metadata" {
					if cid, ok := sub["charge_id"].(string); ok && strings.TrimSpace(cid) != "" {
						out["metadata"] = map[string]any{"charge_id": truncateString(strings.TrimSpace(cid), 128)}
					}
					continue
				}
				if filtered := filterNested(sub, depth+1); len(filtered) > 0 {
					out[k] = filtered
				}
			}
		}
	}
	return out
}

func sanitizeScalar(v any) any {
	switch t := v.(type) {
	case bool, float64, int, int64:
		return t
	case string:
		redacted := secretTokenRE.ReplaceAllString(t, "[redacted]")
		redacted = cpfCnpjRawRE.ReplaceAllString(redacted, "[doc]")
		return truncateString(redacted, 200)
	default:
		return nil
	}
}

func ensureMaxJSONBytes(out []byte, provider string, rawLen int) []byte {
	if len(out) <= maxSanitizedPayloadBytes {
		return out
	}
	minimal, _ := json.Marshal(map[string]any{
		"_truncated": true,
		"provider":   truncateString(provider, 32),
		"bytes":      rawLen,
	})
	if len(minimal) <= maxSanitizedPayloadBytes {
		return minimal
	}
	return []byte(`{"_truncated":true}`)
}

// SanitizeWebhookError scrubs secret/token/document patterns and caps length.
func SanitizeWebhookError(msg string) string {
	s := strings.TrimSpace(msg)
	if s == "" {
		return ""
	}
	s = secretTokenRE.ReplaceAllString(s, "[redacted]")
	s = cpfCnpjRawRE.ReplaceAllString(s, "[doc]")
	return truncateString(s, 500)
}

func truncateString(s string, maxRunes int) string {
	if maxRunes <= 0 {
		return ""
	}
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes])
}
