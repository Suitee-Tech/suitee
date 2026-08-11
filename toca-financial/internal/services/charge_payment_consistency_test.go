package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type recordingChargeTransferHook struct {
	calls int
}

func (h *recordingChargeTransferHook) EnsureMonthlyForChargePaid(context.Context, *charge.Charge) error {
	h.calls++
	return nil
}

type recordingCollectionResolver struct {
	calls int
}

func (r *recordingCollectionResolver) ResolveChargePayment(context.Context, string, string) error {
	r.calls++
	return nil
}

func TestMarkPaidIdempotentReleasesDownstreamOnlyAfterFullPayment(t *testing.T) {
	c, err := charge.New("contract-1", "payer-1", "owner-1", "property-1", "tenant-1", charge.TypeRent, "Rent", "2026-08", 100, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	repo := &mockChargeRepo{ch: c}
	hook := &recordingChargeTransferHook{}
	resolver := &recordingCollectionResolver{}
	svc := NewChargeService(repo, nil)
	svc.SetTransferHook(hook)
	svc.SetCollectionResolver(resolver)
	paidAt := time.Date(2026, 8, 10, 12, 0, 0, 0, time.UTC)

	partial, err := svc.MarkPaidIdempotent(context.Background(), c.TenantID, c.ID, "PIX", 40, "payment-1", paidAt)
	if err != nil {
		t.Fatalf("partial payment: %v", err)
	}
	if partial.Status != charge.StatusPartiallyPaid || hook.calls != 0 || resolver.calls != 0 {
		t.Fatalf("partial payment released downstream: status=%s hook=%d collection=%d", partial.Status, hook.calls, resolver.calls)
	}

	paid, err := svc.MarkPaidIdempotent(context.Background(), c.TenantID, c.ID, "PIX", 60, "payment-2", paidAt.Add(time.Hour))
	if err != nil {
		t.Fatalf("final payment: %v", err)
	}
	if paid.Status != charge.StatusPaid || hook.calls != 1 || resolver.calls != 1 {
		t.Fatalf("full payment did not release downstream once: status=%s hook=%d collection=%d", paid.Status, hook.calls, resolver.calls)
	}
}

func TestMarkPaidIdempotentDoesNotDuplicateBalance(t *testing.T) {
	c, err := charge.New("contract-1", "payer-1", "owner-1", "property-1", "tenant-1", charge.TypeRent, "Rent", "2026-08", 100, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	svc := NewChargeService(&mockChargeRepo{ch: c}, nil)
	paidAt := time.Date(2026, 8, 10, 12, 0, 0, 0, time.UTC)

	if _, err := svc.MarkPaidIdempotent(context.Background(), c.TenantID, c.ID, "PIX", 40, "payment-1", paidAt); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.MarkPaidIdempotent(context.Background(), c.TenantID, c.ID, "PIX", 40, "payment-1", paidAt.Add(time.Minute)); err != nil {
		t.Fatalf("idempotent retry: %v", err)
	}
	if c.PaidAmount == nil || c.PaidAmount.Cents() != 4000 || len(c.Payments) != 1 {
		t.Fatalf("retry duplicated payment: paid=%v payments=%d", c.PaidAmount, len(c.Payments))
	}
}
