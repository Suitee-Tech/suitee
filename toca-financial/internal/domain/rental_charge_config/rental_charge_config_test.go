package rental_charge_config

import (
	"testing"
	"time"
)

func TestCalculateProRataAmount(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got := CalculateProRataAmount(start, monthly)
	want := int64(70000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestCalculateFirstChargeAmount_SameMonth(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got, err := CalculateFirstChargeAmount(start, monthly, SameMonthProRata)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := int64(70000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestCalculateFirstChargeAmount_Accumulated(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got, err := CalculateFirstChargeAmount(start, monthly, NextMonthAccumulated)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := int64(170000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestNew_RejectsTermLessThanOneMonth(t *testing.T) {
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, 1)
	end := start.AddDate(0, 0, 20)

	_, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err == nil {
		t.Fatalf("expected error, got nil")
	}
}

func TestNew_RejectsPastEndDate(t *testing.T) {
	now := time.Now()
	end := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, -1, 0)
	start := end.AddDate(0, -1, 0)

	_, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err == nil {
		t.Fatalf("expected error, got nil")
	}
}

func TestGetTermInMonths(t *testing.T) {
	start := time.Date(2026, 4, 16, 0, 0, 0, 0, time.UTC)
	end := time.Date(2028, 10, 16, 0, 0, 0, 0, time.UTC)

	cfg, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.GetTermInMonths() != 30 {
		t.Fatalf("expected 30, got %d", cfg.GetTermInMonths())
	}
}
