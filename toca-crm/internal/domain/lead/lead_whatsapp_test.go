package lead

import "testing"

func TestNewLeadWithOptionalTenant_WhatsAppAllowsBusinessDisplayName(t *testing.T) {
	l, err := NewLeadWithOptionalTenant("  Empresa Exemplo  ", "whatsapp++5511900000002@noreply.toca.internal", "+5511900000002", "", LeadSourceWhatsApp, "", nil, "", "tenant-1")
	if err != nil {
		t.Fatalf("expected mononym WhatsApp lead name to be accepted, got err: %v", err)
	}
	if l.Name != "Empresa Exemplo" || l.Source != LeadSourceWhatsApp {
		t.Fatalf("unexpected lead: name=%q source=%q", l.Name, l.Source)
	}

	fallback, err := NewLeadWithOptionalTenant(" ", "whatsapp++5511999990000@noreply.toca.internal", "+5511999990000", "", LeadSourceWhatsApp, "", nil, "", "tenant-1")
	if err != nil {
		t.Fatalf("expected empty WhatsApp lead name to use fallback, got err: %v", err)
	}
	if fallback.Name != "Contato via WhatsApp" {
		t.Fatalf("expected fallback name, got %q", fallback.Name)
	}

	// Non-WhatsApp leads keep strict surname validation.
	if _, err := NewLeadWithOptionalTenant("MarcaExemplo", "empresa@example.com", "+5511900000002", "", LeadSourceManual, "", nil, "", "tenant-1"); err == nil {
		t.Fatal("expected strict surname validation to remain active for MANUAL leads")
	}
}
