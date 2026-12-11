package service

import (
	"context"
	"testing"
)

func TestEventConsumer_WhatsAppPreferencesGateDispatches(t *testing.T) {
	bus := newRealtimeTestEventBus()
	dispatcher := &spyExternalDispatcher{}
	inAppSvc := NewInAppNotificationService(&mockInAppRepo{}, nil)
	prefs := &fakeNotifPrefsChecker{allow: false}

	consumer := NewEventConsumer(bus, nil, inAppSvc).
		WithExternalDispatcher(dispatcher).
		WithNotificationPrefs(prefs)
	consumer.authClient = nil
	if err := consumer.Start(context.Background()); err != nil {
		t.Fatalf("Start: %v", err)
	}

	// 1. Bloqueado quando preferências desabilitam Leads/n2, SLA/n15 ou Contratos/n16.
	if err := bus.handlers["lead.assigned"](context.Background(), realtimeTestEvent{
		id: "evt-la-1", name: "lead.assigned",
		payload: map[string]interface{}{
			"lead_id": "l1", "tenant_id": "t1", "broker_id": "b1",
			"channels": []string{"whatsapp"},
		},
	}); err != nil {
		t.Fatalf("lead.assigned: %v", err)
	}
	if err := bus.handlers["lead.escalated"](context.Background(), realtimeTestEvent{
		id: "evt-le-1", name: "lead.escalated",
		payload: map[string]interface{}{
			"lead_id": "l1", "tenant_id": "t1", "action": "notify_whatsapp", "step_label": "Alerta",
		},
	}); err != nil {
		t.Fatalf("lead.escalated: %v", err)
	}
	if err := bus.handlers["lead.first_contact_sla_violated"](context.Background(), realtimeTestEvent{
		id: "evt-sla-1", name: "lead.first_contact_sla_violated",
		payload: map[string]interface{}{
			"lead_id": "l1", "tenant_id": "t1", "assigned_broker_id": "b1", "minutes_overdue": 15, "sla_minutes": 60,
		},
	}); err != nil {
		t.Fatalf("lead.first_contact_sla_violated: %v", err)
	}
	if err := bus.handlers["signature.envelope_activated"](context.Background(), realtimeTestEvent{
		id: "evt-sig-1", name: "signature.envelope_activated",
		payload: map[string]interface{}{
			"tenant_id": "t1",
			"signers":   []map[string]interface{}{{"name": "Maria", "phone_number": "11999990000", "signing_url": "https://assinar"}},
		},
	}); err != nil {
		t.Fatalf("signature.envelope_activated: %v", err)
	}

	if dispatcher.whatsAppCalls != 0 || dispatcher.directCalls != 0 {
		t.Fatalf("expected 0 WhatsApp dispatches when blocked, got wa=%d direct=%d", dispatcher.whatsAppCalls, dispatcher.directCalls)
	}
	if len(prefs.calls) != 4 {
		t.Fatalf("expected 4 preference checks, got %d: %+v", len(prefs.calls), prefs.calls)
	}
	if prefs.calls[0].ruleID != "n2" || !prefs.calls[0].respectQuietHours {
		t.Fatalf("unexpected lead.assigned check: %+v", prefs.calls[0])
	}
	if prefs.calls[1].ruleID != "n15" || !prefs.calls[1].respectQuietHours {
		t.Fatalf("unexpected lead.escalated check: %+v", prefs.calls[1])
	}
	if prefs.calls[2].ruleID != "n15" || !prefs.calls[2].respectQuietHours {
		t.Fatalf("unexpected lead.first_contact_sla_violated check: %+v", prefs.calls[2])
	}
	if prefs.calls[3].ruleID != "n16" || prefs.calls[3].category != "Contratos" || prefs.calls[3].respectQuietHours {
		t.Fatalf("expected signature.envelope_activated n16/Contratos with respectQuietHours=false, got %+v", prefs.calls[3])
	}

	// 2. Permitido quando preferências liberam.
	prefs.allow = true
	_ = bus.handlers["lead.assigned"](context.Background(), realtimeTestEvent{
		id: "evt-la-2", name: "lead.assigned",
		payload: map[string]interface{}{
			"lead_id": "l1", "tenant_id": "t1", "broker_id": "b1",
			"channels": []string{"whatsapp"},
		},
	})
	_ = bus.handlers["signature.envelope_activated"](context.Background(), realtimeTestEvent{
		id: "evt-sig-2", name: "signature.envelope_activated",
		payload: map[string]interface{}{
			"tenant_id": "t1",
			"signers":   []map[string]interface{}{{"name": "Maria", "phone_number": "11999990000", "signing_url": "https://assinar"}},
		},
	})
	if dispatcher.whatsAppCalls != 1 || dispatcher.directCalls != 1 {
		t.Fatalf("expected 1 wa + 1 direct dispatch when allowed, got wa=%d direct=%d", dispatcher.whatsAppCalls, dispatcher.directCalls)
	}
}

type spyExternalDispatcher struct {
	whatsAppCalls int
	directCalls   int
}

func (s *spyExternalDispatcher) DispatchWhatsApp(_ context.Context, _, _, _, _ string) error {
	s.whatsAppCalls++
	return nil
}

func (s *spyExternalDispatcher) DispatchDirectWhatsApp(_ context.Context, _, _, _ string) error {
	s.directCalls++
	return nil
}

func (s *spyExternalDispatcher) DispatchSMS(context.Context, string, string, string) error {
	return nil
}

func (s *spyExternalDispatcher) DispatchEmail(context.Context, string, string, string, string) error {
	return nil
}

type fakeNotifPrefsChecker struct {
	allow bool
	calls []struct {
		tenantID          string
		ruleID            string
		category          string
		respectQuietHours bool
	}
}

func (f *fakeNotifPrefsChecker) IsWhatsAppAllowed(_ context.Context, tenantID, ruleID, category string, respectQuietHours bool) bool {
	f.calls = append(f.calls, struct {
		tenantID          string
		ruleID            string
		category          string
		respectQuietHours bool
	}{tenantID, ruleID, category, respectQuietHours})
	return f.allow
}
