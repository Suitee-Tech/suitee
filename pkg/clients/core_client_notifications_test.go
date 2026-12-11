package clients

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestGetNotificationSettings_CachesAndSendsInternalHeaders(t *testing.T) {
	t.Setenv("INTERNAL_API_KEY", "chave-interna-notif")
	InvalidateNotificationSettingsCache()
	t.Cleanup(func() { InvalidateNotificationSettingsCache() })

	var calls int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/api/v1/core/internal/notification-settings" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		if got := r.URL.Query().Get("tenant_id"); got != "t-notif" {
			t.Fatalf("tenant_id = %q, want t-notif", got)
		}
		if got := r.Header.Get("X-Internal-Key"); got != "chave-interna-notif" {
			t.Fatalf("X-Internal-Key = %q", got)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"tenant_id": "t-notif",
			"channels": [{"id":"n2","label":"Lead","email":true,"whatsapp":false,"inApp":true,"category":"Leads"}],
			"quietHoursStart": "22:00",
			"quietHoursEnd": "07:00"
		}`))
	}))
	defer server.Close()

	c := &CoreClient{BaseURL: server.URL, HTTPClient: server.Client()}
	got, err := c.GetNotificationSettings(context.Background(), "t-notif")
	if err != nil {
		t.Fatalf("GetNotificationSettings: %v", err)
	}
	if len(got.Channels) != 1 || got.Channels[0].WhatsApp {
		t.Fatalf("unexpected channels: %+v", got.Channels)
	}
	if _, err := c.GetNotificationSettings(context.Background(), "t-notif"); err != nil {
		t.Fatalf("second GetNotificationSettings: %v", err)
	}
	if calls != 1 {
		t.Fatalf("expected 1 HTTP call due to cache, got %d", calls)
	}
}

func TestIsWhatsAppAllowed_FailsOpenWhenCoreUnavailable(t *testing.T) {
	InvalidateNotificationSettingsCache()
	t.Cleanup(func() { InvalidateNotificationSettingsCache() })

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	c := &CoreClient{BaseURL: server.URL, HTTPClient: server.Client()}
	if !c.IsWhatsAppAllowed(context.Background(), "t-down", "n2", "Leads", true) {
		t.Fatal("expected fail-open=true when core returns 500")
	}

	var nilClient *CoreClient
	if !nilClient.IsWhatsAppAllowed(context.Background(), "t-down", "n2", "Leads", true) {
		t.Fatal("expected fail-open=true when CoreClient is nil")
	}
}

func TestEvalNotificationWhatsAppAllowed_RulesCategoriesAndQuietHours(t *testing.T) {
	loc := time.FixedZone("BRT", -3*3600)

	// Exact rule disabled overrides category.
	cfg := &NotificationSettingsDTO{
		Channels: []NotificationChannelSetting{
			{ID: "n1", Category: "Leads", WhatsApp: true},
			{ID: "n2", Category: "Leads", WhatsApp: false},
			{ID: "n6", Category: "Contratos", WhatsApp: false},
		},
		QuietHoursStart: "22:00",
		QuietHoursEnd:   "07:00",
	}
	midday := time.Date(2026, 12, 11, 14, 0, 0, 0, loc)
	lateNight := time.Date(2026, 12, 11, 23, 30, 0, 0, loc)
	earlyMorning := time.Date(2026, 12, 12, 6, 45, 0, 0, loc)
	afterQuiet := time.Date(2026, 12, 12, 7, 0, 0, 0, loc)

	if EvalNotificationWhatsAppAllowed(cfg, loc, midday, "n2", "Leads", true) {
		t.Fatal("expected n2 disabled by exact rule")
	}
	if !EvalNotificationWhatsAppAllowed(cfg, loc, midday, "n1", "Leads", true) {
		t.Fatal("expected n1 allowed outside quiet hours")
	}
	// Missing n15 falls back to Leads category (at least one enabled: n1=true).
	if !EvalNotificationWhatsAppAllowed(cfg, loc, midday, "n15", "Leads", true) {
		t.Fatal("expected missing rule n15 to fall back to Leads category")
	}
	// Missing n16 falls back to Contratos category (all saved Contratos have whatsapp=false).
	if EvalNotificationWhatsAppAllowed(cfg, loc, midday, "n16", "Contratos", false) {
		t.Fatal("expected Contratos category disabled when all Contratos rules have whatsapp=false")
	}

	// Overnight quiet hours check (22:00 → 07:00).
	if EvalNotificationWhatsAppAllowed(cfg, loc, lateNight, "n1", "Leads", true) {
		t.Fatal("expected lateNight 23:30 inside quiet hours")
	}
	if EvalNotificationWhatsAppAllowed(cfg, loc, earlyMorning, "n1", "Leads", true) {
		t.Fatal("expected earlyMorning 06:45 inside quiet hours")
	}
	if !EvalNotificationWhatsAppAllowed(cfg, loc, afterQuiet, "n1", "Leads", true) {
		t.Fatal("expected 07:00 allowed after quiet hours end")
	}
	// When respectQuietHours=false (critical user action), quiet hours are bypassed if rule enabled.
	if !EvalNotificationWhatsAppAllowed(cfg, loc, lateNight, "n1", "Leads", false) {
		t.Fatal("expected respectQuietHours=false to bypass quiet hours")
	}

	// Same-day quiet hours window (12:00 → 14:00).
	sameDayCfg := &NotificationSettingsDTO{QuietHoursStart: "12:00", QuietHoursEnd: "14:00"}
	if EvalNotificationWhatsAppAllowed(sameDayCfg, loc, time.Date(2026, 12, 11, 12, 30, 0, 0, loc), "n2", "Leads", true) {
		t.Fatal("expected 12:30 inside 12:00-14:00 quiet hours")
	}
	if !EvalNotificationWhatsAppAllowed(sameDayCfg, loc, time.Date(2026, 12, 11, 14, 0, 0, 0, loc), "n2", "Leads", true) {
		t.Fatal("expected 14:00 allowed outside 12:00-14:00 quiet hours")
	}
}
