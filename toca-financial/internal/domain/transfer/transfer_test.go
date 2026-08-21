package transfer

import (
	"errors"
	"testing"
	"time"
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

func TestOwnerTransfer_AllocatedBalanceDrivesAvailableNet(t *testing.T) {
	tr := New("c-1", "o-1", "p-1", "t-1", "2026-08", 5000, 8, 0, 0, nil, "")
	balance, err := NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatalf("NewOwnerBalance: %v", err)
	}
	if err := tr.SetAllocatedOwnerBalance(balance, 40000); err != nil {
		t.Fatalf("SetAllocatedOwnerBalance: %v", err)
	}
	if tr.AdminFeeAmount != 400 || tr.NetAmount != 4600 {
		t.Fatalf("allocated values: fee=%.2f net=%.2f", tr.AdminFeeAmount, tr.NetAmount)
	}
	if tr.OwnerBalance == nil || tr.OwnerBalance.TotalCents != 560000 || tr.OwnerBalance.ReservedCents != 100000 || tr.OwnerBalance.AvailableCents() != 460000 {
		t.Fatalf("owner balance not preserved: %+v", tr.OwnerBalance)
	}

	tr.OtherDeductions = 100
	tr.Calculate()
	if tr.OwnerBalance.BlockedCents != 10000 || tr.OwnerBalance.ReservedCents != 100000 || tr.OwnerBalance.AvailableCents() != 450000 || tr.NetAmount != 4500 {
		t.Fatalf("deduction did not block only available owner balance: transfer=%+v balance=%+v", tr, tr.OwnerBalance)
	}
	if tr.AdminFeeAmount != 400 {
		t.Fatalf("allocation-derived admin fee was recomputed: %.2f", tr.AdminFeeAmount)
	}
}

func TestOwnerTransfer_ManagedBillMovementsConsumeAndReleaseWithoutChangingAvailable(t *testing.T) {
	tr := New("contract-1", "owner-1", "property-1", "tenant-1", "2026-08", 5000, 8, 0, 0, nil, "")
	tr.ID = "transfer-1"
	balance, err := NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := tr.SetAllocatedOwnerBalance(balance, 40000); err != nil {
		t.Fatal(err)
	}

	paidAt := time.Date(2026, time.August, 12, 12, 0, 0, 0, time.UTC)
	consume := OwnerBalanceMovement{
		ID: "managed-bill.payment:condo", ManagedBillID: "bill-condo",
		Type: OwnerBalanceMovementConsumeReserved, AmountCents: 70000, Actor: "payer-1", At: paidAt,
	}
	changed, err := tr.ApplyOwnerBalanceMovement(consume)
	if err != nil || !changed {
		t.Fatalf("consume reserve: changed=%v err=%v", changed, err)
	}
	if got := *tr.OwnerBalance; got.TotalCents != 490000 || got.ReservedCents != 30000 || got.AvailableCents() != 460000 {
		t.Fatalf("after R$700 payment = %+v, want total=490000 reserved=30000 available=460000", got)
	}
	if tr.NetAmount != 4600 {
		t.Fatalf("net after managed-bill payment = %.2f, want 4600.00", tr.NetAmount)
	}

	changed, err = tr.ApplyOwnerBalanceMovement(consume)
	if err != nil || changed || len(tr.OwnerBalanceMovements) != 1 {
		t.Fatalf("same movement retry: changed=%v movements=%d err=%v", changed, len(tr.OwnerBalanceMovements), err)
	}
	divergentID := consume
	divergentID.ID = "managed-bill.payment:condo:second-command"
	if changed, err = tr.ApplyOwnerBalanceMovement(divergentID); err == nil || changed {
		t.Fatalf("same bill with another movement id must fail: changed=%v err=%v", changed, err)
	}

	release := OwnerBalanceMovement{
		ID: "managed-bill.cancel:iptu", ManagedBillID: "bill-iptu",
		Type: OwnerBalanceMovementReleaseReserved, AmountCents: 30000, Actor: "operator-1", At: paidAt.Add(time.Hour),
	}
	changed, err = tr.ApplyOwnerBalanceMovement(release)
	if err != nil || !changed {
		t.Fatalf("release reserve: changed=%v err=%v", changed, err)
	}
	if got := *tr.OwnerBalance; got.TotalCents != 490000 || got.ReservedCents != 0 || got.AvailableCents() != 490000 {
		t.Fatalf("after R$300 cancellation = %+v, want total=490000 reserved=0 available=490000", got)
	}
	if tr.OwnerBalanceBaseTotalCents != 560000 || tr.OwnerBalanceBaseReservedCents != 100000 || len(tr.OwnerBalanceMovements) != 2 {
		t.Fatalf("immutable basis/movements lost: base=%d/%d movements=%+v", tr.OwnerBalanceBaseTotalCents, tr.OwnerBalanceBaseReservedCents, tr.OwnerBalanceMovements)
	}
}

func TestOwnerTransfer_MovementsSurviveEconomicCompositionRetryAndRejectChangedBase(t *testing.T) {
	tr := New("contract-1", "owner-1", "property-1", "tenant-1", "2026-08", 5000, 8, 0, 0, nil, "")
	balance, err := NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := tr.SetAllocatedOwnerBalance(balance, 40000); err != nil {
		t.Fatal(err)
	}
	if _, err := tr.ApplyOwnerBalanceMovement(OwnerBalanceMovement{
		ID: "payment-1", ManagedBillID: "bill-1", Type: OwnerBalanceMovementConsumeReserved,
		AmountCents: 70000, At: time.Date(2026, time.August, 12, 0, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatal(err)
	}

	if err := tr.SetAllocatedOwnerBalance(balance, 40000); err != nil {
		t.Fatalf("same composition retry: %v", err)
	}
	if got := tr.OwnerBalance; got.TotalCents != 490000 || got.ReservedCents != 30000 || got.AvailableCents() != 460000 {
		t.Fatalf("retry resurrected reserve: %+v", got)
	}

	changedBase, err := NewOwnerBalance(570000, 110000, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := tr.SetAllocatedOwnerBalance(changedBase, 40000); !errors.Is(err, ErrOwnerBalanceBaseChanged) {
		t.Fatalf("changed economic base: got %v, want ErrOwnerBalanceBaseChanged", err)
	}
	if got := tr.OwnerBalance; got.TotalCents != 490000 || got.ReservedCents != 30000 {
		t.Fatalf("failed base change mutated current balance: %+v", got)
	}
}

func TestOwnerTransfer_FirstMovementFreezesLegacyAllocationAwareBasis(t *testing.T) {
	tr := New("contract-1", "owner-1", "property-1", "tenant-1", "2026-08", 5000, 8, 0, 0, nil, "")
	// Simulates JSON written before the explicit base and movement fields were
	// introduced: owner_balance exists, but base fields are absent/zero.
	legacyBalance, err := NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	tr.OwnerBalance = &legacyBalance
	tr.OwnerBalanceBaseTotalCents = 0
	tr.OwnerBalanceBaseReservedCents = 0
	changed, err := tr.ApplyOwnerBalanceMovement(OwnerBalanceMovement{
		ID: "payment-legacy", ManagedBillID: "bill-legacy", Type: OwnerBalanceMovementConsumeReserved,
		AmountCents: 70000, At: time.Date(2026, time.August, 12, 0, 0, 0, 0, time.UTC),
	})
	if err != nil || !changed {
		t.Fatalf("first movement on rolling-deployment row: changed=%v err=%v", changed, err)
	}
	if tr.OwnerBalanceBaseTotalCents != 560000 || tr.OwnerBalanceBaseReservedCents != 100000 ||
		tr.OwnerBalance.TotalCents != 490000 || tr.OwnerBalance.ReservedCents != 30000 {
		t.Fatalf("legacy basis was not frozen/replayed: %+v", tr)
	}
}
