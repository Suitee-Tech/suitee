package main

import "testing"

func TestStripSensitiveGuaranteeFields(t *testing.T) {
	payload := map[string]any{
		"type":               "seguro_fianca",
		"rejection_internal": "score abaixo do corte",
		"bureau_code":        "serasa",
		"bureau_ref":         "ref-123",
		"provider_state":     map[string]any{"token": "secret"},
		"nested": map[string]any{
			"provider_name":      "Porto",
			"rejection_internal": "hidden",
			"history": []any{
				map[string]any{
					"status":      "reprovada",
					"bureau_code": "boavista",
					"bureau_ref":  "ref-456",
				},
			},
		},
	}

	stripSensitiveGuaranteeFields(payload)

	if payload["type"] != "seguro_fianca" {
		t.Fatalf("expected type to be preserved, got %v", payload["type"])
	}
	for _, key := range []string{"rejection_internal", "bureau_code", "bureau_ref", "provider_state"} {
		if _, exists := payload[key]; exists {
			t.Fatalf("expected sensitive key %q to be stripped from top-level payload", key)
		}
	}

	nested := payload["nested"].(map[string]any)
	if nested["provider_name"] != "Porto" {
		t.Fatalf("expected nested provider_name to be preserved, got %v", nested["provider_name"])
	}
	if _, exists := nested["rejection_internal"]; exists {
		t.Fatalf("expected nested rejection_internal to be stripped")
	}

	entry := nested["history"].([]any)[0].(map[string]any)
	if entry["status"] != "reprovada" {
		t.Fatalf("expected history status to be preserved, got %v", entry["status"])
	}
	for _, key := range []string{"bureau_code", "bureau_ref"} {
		if _, exists := entry[key]; exists {
			t.Fatalf("expected sensitive key %q to be stripped from slice element", key)
		}
	}
}
