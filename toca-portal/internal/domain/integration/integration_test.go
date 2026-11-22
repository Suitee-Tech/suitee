package integration

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestNewPortalIntegrationProviderContractsStartPending(t *testing.T) {
	for _, portal := range []PortalType{PortalChavesNaMao, PortalImovelWeb} {
		got, err := NewPortalIntegration("tenant-1", portal, "Contato", "contato@example.com", "11999999999", "12h", "STANDARD", "https://portal.example")
		if err != nil {
			t.Fatalf("create %s: %v", portal, err)
		}
		if got.Status != IntegrationPendingHomologation || got.FeedFormat != "provider_xml" {
			t.Fatalf("expected pending provider XML for %s, got status=%s format=%s", portal, got.Status, got.FeedFormat)
		}
	}
}

func TestPortalIntegrationJSONDoesNotExposeCredentials(t *testing.T) {
	got := &PortalIntegration{FeedToken: "feed-token", WebhookSecret: "webhook-secret"}
	encoded, err := json.Marshal(got)
	if err != nil {
		t.Fatalf("marshal integration: %v", err)
	}
	payload := string(encoded)
	if strings.Contains(payload, "feed-token") || strings.Contains(payload, "webhook-secret") {
		t.Fatalf("credentials leaked in API JSON: %s", payload)
	}
}

func TestNewPortalIntegrationGroupUsesBasicAuth(t *testing.T) {
	got, err := NewPortalIntegration("tenant-1", PortalVivaReal, "Contato", "contato@example.com", "11999999999", "12h", "STANDARD", "https://portal.example")
	if err != nil {
		t.Fatalf("create VivaReal integration: %v", err)
	}
	if got.Status != IntegrationActive || got.WebhookAuth != WebhookAuthBasic || got.FeedFormat != "vrsync" {
		t.Fatalf("unexpected default contract: status=%s auth=%s format=%s", got.Status, got.WebhookAuth, got.FeedFormat)
	}
}
