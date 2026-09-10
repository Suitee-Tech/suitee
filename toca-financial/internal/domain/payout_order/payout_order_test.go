package payout_order

import (
	"testing"
)

func newTestOrder(t *testing.T) *PayoutOrder {
	t.Helper()
	o, err := New("tenant-1", SourceCharge, "charge-1", RecipientBroker, "broker-1", "Broker A", 10000, "operator")
	if err != nil {
		t.Fatalf("constructor failed: %v", err)
	}
	if o.Status != StatusPendingReview {
		t.Fatalf("expected initial PENDING_REVIEW, got %s", o.Status)
	}
	return o
}

func TestNew_RejectsZeroAmount(t *testing.T) {
	t.Parallel()
	_, err := New("t", SourceCharge, "x", RecipientBroker, "", "Broker", 0, "op")
	if err == nil {
		t.Fatal("expected error for zero amount")
	}
}

func TestApprove_FromPendingReview(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	if err := o.Approve("operator-1"); err != nil {
		t.Fatalf("approve failed: %v", err)
	}
	if o.Status != StatusApproved {
		t.Fatalf("expected APPROVED, got %s", o.Status)
	}
	if o.ApprovedBy != "operator-1" {
		t.Fatalf("approver not stamped: got %q", o.ApprovedBy)
	}
	if o.ApprovedAt == nil {
		t.Fatal("approved_at not set")
	}
}

func TestApprove_RejectsFromPaid(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	_ = o.Approve("op")
	_ = o.MarkPaid("op", string(SettlementManualPIX), "https://drive/proof", "comprovante.pdf", "", true)
	if err := o.Approve("op"); err == nil {
		t.Fatal("expected error when approving terminal order")
	}
}

func TestMarkPaid_RequiresProof(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	_ = o.Approve("op")
	if err := o.MarkPaid("op", string(SettlementManualPIX), "", "", "", true); err == nil {
		t.Fatal("expected ErrProofRequired")
	}
}

func TestMarkPaid_OnlyFromApproved(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	// directly from PENDING_REVIEW should fail
	if err := o.MarkPaid("op", string(SettlementManualPIX), "https://x", "", "", true); err == nil {
		t.Fatal("expected error when marking PENDING_REVIEW paid")
	}
}

func TestCancel_BlockedAfterPaid(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	_ = o.Approve("op")
	_ = o.MarkPaid("op", string(SettlementManualPIX), "https://x", "x", "", true)
	if err := o.Cancel("op", "oops"); err == nil {
		t.Fatal("expected error when cancelling paid order")
	}
}

func TestAssignGroup_PreservesState(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	if err := o.AssignGroup("group-xyz", "op"); err != nil {
		t.Fatalf("group assignment failed: %v", err)
	}
	if o.GroupID != "group-xyz" {
		t.Fatalf("expected group_id stamped: got %q", o.GroupID)
	}
	if o.Status != StatusPendingReview {
		t.Fatalf("grouping should not change status, got %s", o.Status)
	}
}

func TestTerminal(t *testing.T) {
	t.Parallel()
	o := newTestOrder(t)
	if o.Terminal() {
		t.Fatal("pending order should not be terminal")
	}
	_ = o.Approve("op")
	_ = o.MarkPaid("op", string(SettlementManualPIX), "https://x", "x", "", true)
	if !o.Terminal() {
		t.Fatal("paid order should be terminal")
	}
}
