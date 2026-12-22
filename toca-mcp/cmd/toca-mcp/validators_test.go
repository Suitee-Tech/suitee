package main

import "testing"

func TestValidateSafePathSegment(t *testing.T) {
	for _, valid := range []string{"lead-123", "ctr_99", "0194f0ab-1234-7000-8000-abcdef012345"} {
		if res := validateSafePathSegment(valid, "id"); res != nil {
			t.Fatalf("expected %q to be valid, got %#v", valid, res)
		}
	}
	for _, invalid := range []string{"", ".", "..", "a/b", `a\b`, "a%2fb", "a%5Cb", "id\n"} {
		if res := validateSafePathSegment(invalid, "id"); res == nil {
			t.Fatalf("expected %q to be rejected", invalid)
		}
	}
}

func TestValidateReportURL(t *testing.T) {
	for _, valid := range []string{"", "https://storage.suitee.com.br/laudo.pdf", "http://localhost:9000/bucket/laudo.pdf"} {
		if res := validateReportURL(valid); res != nil {
			t.Fatalf("expected %q to be valid, got %#v", valid, res)
		}
	}
	for _, invalid := range []string{"javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "https://", "https://a.com/x\ny"} {
		if res := validateReportURL(invalid); res == nil {
			t.Fatalf("expected %q to be rejected", invalid)
		}
	}
}
