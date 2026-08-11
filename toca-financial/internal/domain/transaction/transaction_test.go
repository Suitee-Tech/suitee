package transaction

import (
	"errors"
	"testing"
	"time"
)

func TestMarkPaid_OnlyPendingOrOverdue(t *testing.T) {
	paidAt := time.Date(2026, 8, 10, 12, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		name    string
		status  Status
		wantErr bool
	}{
		{name: "pending", status: StatusPending},
		{name: "overdue", status: StatusOverdue},
		{name: "legacy pending", status: StatusPendente},
		{name: "legacy overdue", status: StatusEmAtraso},
		{name: "paid", status: StatusPaid, wantErr: true},
		{name: "reversed", status: StatusReversed, wantErr: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			tx := &Transaction{Status: tc.status}
			err := tx.MarkPaid(paidAt, "PIX")
			if tc.wantErr {
				if !errors.Is(err, ErrInvalidStatusTransition) {
					t.Fatalf("expected invalid transition, got %v", err)
				}
				if tx.Status != tc.status {
					t.Fatalf("invalid transition changed status to %s", tx.Status)
				}
				return
			}
			if err != nil {
				t.Fatalf("mark paid: %v", err)
			}
			if tx.Status != StatusPaid {
				t.Fatalf("expected canonical PAID, got %s", tx.Status)
			}
		})
	}
}

func TestMarkReversed_IsTerminal(t *testing.T) {
	tx := &Transaction{Status: StatusPaid, Type: TypeReceita}
	if err := tx.MarkReversed(); err != nil {
		t.Fatalf("mark reversed: %v", err)
	}
	if tx.Status != StatusReversed {
		t.Fatalf("expected REVERSED, got %s", tx.Status)
	}
	if err := tx.MarkReversed(); !errors.Is(err, ErrInvalidStatusTransition) {
		t.Fatalf("second reversal must fail, got %v", err)
	}
	if err := tx.MarkPaid(time.Now(), "PIX"); !errors.Is(err, ErrInvalidStatusTransition) {
		t.Fatalf("settling a reversal must fail, got %v", err)
	}
	if err := ValidateStatusTransition(StatusReversed, StatusPending); !errors.Is(err, ErrInvalidStatusTransition) {
		t.Fatalf("generic update must not reopen a reversal, got %v", err)
	}
}

func TestReverse_RejectsNonPaidAndEstornoTransactions(t *testing.T) {
	pending := &Transaction{Status: StatusPending, Type: TypeReceita}
	if _, err := pending.Reverse("reason", "original"); !errors.Is(err, ErrInvalidStatusTransition) {
		t.Fatalf("pending transaction must not create a reversal, got %v", err)
	}
	estorno := &Transaction{Status: StatusPaid, Type: TypeEstorno}
	if _, err := estorno.Reverse("reason", "original"); !errors.Is(err, ErrInvalidStatusTransition) {
		t.Fatalf("estorno transaction must not be reversed, got %v", err)
	}
}
