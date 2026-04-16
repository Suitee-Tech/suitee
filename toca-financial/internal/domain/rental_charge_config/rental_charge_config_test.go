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

