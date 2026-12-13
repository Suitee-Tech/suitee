package metrics

import "testing"

func TestWave4WhatsappSessionsConnectedClampAndSnapshot(t *testing.T) {
	SetWhatsappSessionsConnectedCount(0)
	if got := commWhatsappSessionsConnected.Load(); got != 0 {
		t.Fatalf("expected initial count 0, got %d", got)
	}

	// Repeated negative deltas must clamp at 0.
	SetWhatsappSessionsConnected(-5)
	if got := commWhatsappSessionsConnected.Load(); got != 0 {
		t.Fatalf("expected count clamped at 0, got %d", got)
	}

	SetWhatsappSessionsConnected(3)
	SetWhatsappSessionsConnected(-1)
	if got := commWhatsappSessionsConnected.Load(); got != 2 {
		t.Fatalf("expected count 2, got %d", got)
	}

	// Snapshot overwrites drift cleanly.
	SetWhatsappSessionsConnectedCount(7)
	if got := commWhatsappSessionsConnected.Load(); got != 7 {
		t.Fatalf("expected snapshot 7, got %d", got)
	}
	SetWhatsappSessionsConnectedCount(-2)
	if got := commWhatsappSessionsConnected.Load(); got != 0 {
		t.Fatalf("expected negative snapshot clamped at 0, got %d", got)
	}
}
