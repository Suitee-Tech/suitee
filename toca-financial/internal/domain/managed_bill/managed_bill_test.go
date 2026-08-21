package managed_bill

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func validReservedInput() NewReservedInput {
	return NewReservedInput{
		TenantID:           "tenant-1",
		SourceKey:          "managed-bill:charge-item-1",
		SourceTransferID:   "transfer-1",
		SourceChargeID:     "charge-1",
		SourceChargeItemID: "charge-item-1",
		ContractID:         "contract-1",
		PropertyID:         "property-1",
		OwnerID:            "owner-1",
		Component:          "condominio",
		Creditor:           "Condominio Edificio Toca",
		Description:        "Condominio agosto/2026",
		AmountCents:        70000,
		DueDate:            time.Date(2026, time.August, 15, 18, 30, 0, 0, time.FixedZone("BRT", -3*60*60)),
		CompetenceMonth:    "2026-08",
		ReservedBy:         "system:charge-paid",
		ReservedAt:         time.Date(2026, time.August, 10, 12, 0, 0, 0, time.UTC),
	}
}

func TestNewReserved_NormalizesDateAndPublicJSON(t *testing.T) {
	bill, err := NewReserved(validReservedInput())
	if err != nil {
		t.Fatalf("NewReserved: %v", err)
	}
	wantDueDate := time.Date(2026, time.August, 15, 0, 0, 0, 0, time.UTC)
	if !bill.DueDate.Equal(wantDueDate) {
		t.Fatalf("DueDate = %v, want %v", bill.DueDate, wantDueDate)
	}
	if bill.Status != StatusReserved || bill.Version != 1 || len(bill.History) != 1 {
		t.Fatalf("unexpected initial lifecycle: status=%s version=%d history=%+v", bill.Status, bill.Version, bill.History)
	}

	payload, err := json.Marshal(bill)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(payload, &fields); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if _, ok := fields["charge_item_id"]; !ok {
		t.Fatal("public JSON must expose charge_item_id")
	}
	if _, ok := fields["creditor_name"]; !ok {
		t.Fatal("public JSON must expose creditor_name")
	}
	if _, stale := fields["source_charge_item_id"]; stale {
		t.Fatal("public JSON must not expose stale source_charge_item_id")
	}
	if _, stale := fields["creditor"]; stale {
		t.Fatal("public JSON must not expose stale creditor")
	}
}

func TestNewReserved_TruncatesAuditTimeToPostgresPrecision(t *testing.T) {
	input := validReservedInput()
	input.ReservedAt = time.Date(2026, time.August, 10, 12, 0, 0, 123_456_789, time.UTC)

	bill, err := NewReserved(input)
	if err != nil {
		t.Fatalf("NewReserved: %v", err)
	}
	want := time.Date(2026, time.August, 10, 12, 0, 0, 123_456_000, time.UTC)
	if !bill.ReservedAt.Equal(want) || !bill.CreatedAt.Equal(want) ||
		!bill.UpdatedAt.Equal(want) || len(bill.History) != 1 || !bill.History[0].At.Equal(want) {
		t.Fatalf("audit timestamps were not normalized to microseconds: %+v", bill)
	}
}

func TestNewReserved_RequiresCreditorAndValidCompetence(t *testing.T) {
	in := validReservedInput()
	in.Creditor = " "
	if _, err := NewReserved(in); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("blank creditor: got %v, want ErrInvalidInput", err)
	}
	in = validReservedInput()
	in.CompetenceMonth = "2026-13"
	if _, err := NewReserved(in); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("invalid competence: got %v, want ErrInvalidInput", err)
	}
}

func TestManagedBill_LifecycleRequiresReferencesAndCannotCancelPaid(t *testing.T) {
	bill, err := NewReserved(validReservedInput())
	if err != nil {
		t.Fatal(err)
	}
	approvedAt := time.Date(2026, time.August, 11, 9, 0, 0, 0, time.UTC)
	if err := bill.Approve("approver-1", approvedAt); err != nil {
		t.Fatalf("Approve: %v", err)
	}
	if err := bill.MarkPaid("payer-1", "pix-too-early", "journal-source-early", approvedAt.Add(-time.Second)); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("payment before approval: got %v, want ErrInvalidInput", err)
	}
	if bill.Status != StatusApproved || bill.Version != 2 {
		t.Fatalf("rejected timestamp mutated lifecycle: status=%s version=%d", bill.Status, bill.Version)
	}
	if err := bill.MarkPaid("payer-1", "", "journal-source-1", approvedAt.Add(time.Hour)); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("blank payment reference: got %v, want ErrInvalidInput", err)
	}
	paidAt := approvedAt.Add(time.Hour)
	if err := bill.MarkPaid("payer-1", "pix-e2e-1", "journal-source-1", paidAt); err != nil {
		t.Fatalf("MarkPaid: %v", err)
	}
	if bill.Status != StatusPaid || bill.Version != 3 || bill.PaymentReference != "pix-e2e-1" {
		t.Fatalf("unexpected paid state: %+v", bill)
	}
	if err := bill.Cancel("operator-1", "duplicated bill", paidAt.Add(time.Hour)); !errors.Is(err, ErrInvalidTransition) {
		t.Fatalf("paid bill cancellation: got %v, want ErrInvalidTransition", err)
	}
	if err := bill.Reconcile("operator-1", "", paidAt.Add(time.Hour)); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("blank reconciliation reference: got %v, want ErrInvalidInput", err)
	}
	if err := bill.Reconcile("operator-1", "bank-statement-1", paidAt.Add(time.Hour)); err != nil {
		t.Fatalf("Reconcile: %v", err)
	}
	if bill.Status != StatusReconciled || bill.Version != 4 || len(bill.History) != 4 {
		t.Fatalf("unexpected reconciled lifecycle: status=%s version=%d history=%+v", bill.Status, bill.Version, bill.History)
	}
}

func TestManagedBill_CancelRequiresReason(t *testing.T) {
	bill, err := NewReserved(validReservedInput())
	if err != nil {
		t.Fatal(err)
	}
	if err := bill.Cancel("operator-1", "", time.Time{}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("blank reason: got %v, want ErrInvalidInput", err)
	}
	if err := bill.Cancel("operator-1", "owner will pay directly", time.Time{}); err != nil {
		t.Fatalf("Cancel: %v", err)
	}
	if bill.Status != StatusCancelled || bill.CancellationReason != "owner will pay directly" || bill.Version != 2 {
		t.Fatalf("unexpected cancelled state: %+v", bill)
	}
}

func TestManagedBill_SameEconomicIdentityUsesCalendarDueDate(t *testing.T) {
	first, err := NewReserved(validReservedInput())
	if err != nil {
		t.Fatal(err)
	}
	otherInput := validReservedInput()
	otherInput.DueDate = time.Date(2026, time.August, 15, 23, 59, 0, 0, time.UTC)
	second, err := NewReserved(otherInput)
	if err != nil {
		t.Fatal(err)
	}
	if !first.SameEconomicIdentity(second) {
		t.Fatalf("same calendar due date should be idempotent: first=%v second=%v", first.DueDate, second.DueDate)
	}
	second.AmountCents++
	if first.SameEconomicIdentity(second) {
		t.Fatal("different amount must not share economic identity")
	}
}
