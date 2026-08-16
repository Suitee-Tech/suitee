package transfer

import (
	"errors"
	"testing"
)

func TestNew_seedsHistoryAndStatus(t *testing.T) {
	tr := New("c-1", "o-1", "p-1", "t-1", "2026-05", 3000, 8, 0, 0, nil, "")
	if tr.Status != StatusPending {
		t.Fatalf("expected pending, got %s", tr.Status)
	}
	if len(tr.History) != 1 || tr.History[0].Action != "created" {
		t.Fatalf("expected initial created history entry, got %+v", tr.History)
	}
	if tr.NetAmount == 0 {
		t.Fatal("expected NetAmount populated by Calculate()")
	}
}

func TestApprove_happyPath(t *testing.T) {
	tr := New("c-1", "o-1", "p-1", "t-1", "2026-05", 3000, 8, 0, 0, nil, "")
	if err := tr.Approve("user-42", "Ana Souza"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tr.Status != StatusApproved {
		t.Fatalf("expected approved, got %s", tr.Status)
	}
	if tr.ApprovedBy != "user-42" {
		t.Fatalf("expected actor user-42, got %q", tr.ApprovedBy)
	}
	if tr.ApprovedAt == nil {
		t.Fatal("expected ApprovedAt timestamp")
	}
	if len(tr.History) != 2 {
		t.Fatalf("expected 2 history entries, got %d", len(tr.History))
	}
	last := tr.History[1]
	if last.Action != "approved" || last.Actor != "user-42" || last.ActorLabel != "Ana Souza" {
		t.Fatalf("expected approved history entry with snapshot label, got %+v", last)
	}
}

func TestApprove_rejectsNonPending(t *testing.T) {
	tr := New("c-1", "o-1", "p-1", "t-1", "2026-05", 3000, 8, 0, 0, nil, "")
	if err := tr.Approve("user-42", ""); err != nil {
		t.Fatal(err)
	}
	if err := tr.Approve("user-42", ""); !errors.Is(err, ErrCannotApprove) {
		t.Fatalf("expected ErrCannotApprove, got %v", err)
	}
}

func TestProcess_requiresApproved(t *testing.T) {
	tr := New("c-1", "o-1", "p-1", "t-1", "2026-05", 3000, 8, 0, 0, nil, "")
	if err := tr.Process("user-42", "Ana"); !errors.Is(err, ErrCannotProcess) {
		t.Fatalf("expected ErrCannotProcess from pending, got %v", err)
	}
	if err := tr.Approve("user-42", "Ana"); err != nil {
		t.Fatal(err)
	}
	if err := tr.Process("user-99", "Carlos"); err != nil {
		t.Fatalf("unexpected error processing: %v", err)
	}
	if tr.Status != StatusProcessed || tr.ProcessedBy != "user-99" || tr.ProcessedAt == nil {
		t.Fatalf("processed state not applied: status=%s by=%s at=%v", tr.Status, tr.ProcessedBy, tr.ProcessedAt)
	}
	if len(tr.History) != 3 {
		t.Fatalf("expected 3 history entries (created+approved+processed), got %d", len(tr.History))
	}
	want := []string{"created", "approved", "processed"}
	for i, w := range want {
		if tr.History[i].Action != w {
			t.Errorf("history[%d]: want %q got %q", i, w, tr.History[i].Action)
		}
	}
	if tr.History[1].ActorLabel != "Ana" || tr.History[2].ActorLabel != "Carlos" {
		t.Errorf("expected actor labels stamped, got approved=%q processed=%q", tr.History[1].ActorLabel, tr.History[2].ActorLabel)
	}
}

func TestOwnerBalance_AvailableIsDerived(t *testing.T) {
	b, err := NewOwnerBalance(5000, 1000, 500)
	if err != nil {
		t.Fatalf("NewOwnerBalance: %v", err)
	}
	if got := b.AvailableCents(); got != 3500 {
		t.Fatalf("available = %d, want 3500", got)
	}
}

func TestOwnerBalance_RejectsExceedingBuckets(t *testing.T) {
	if _, err := NewOwnerBalance(5000, 4000, 2000); err == nil {
		t.Fatal("expected error when reserved+blocked exceed total")
	}
	if _, err := NewOwnerBalance(-1, 0, 0); err == nil {
		t.Fatal("expected error for negative total")
	}
}
