package services

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type paymentGateTransferRepo struct {
	existing    *transfer.OwnerTransfer
	createCalls int
	lookupCalls int
}

type chargeIdentityTransferRepo struct {
	items                 []*transfer.OwnerTransfer
	deductionClaims       map[string]string
	deductionClaimDetails map[string]transfer.Deduction
}

func cloneOwnerTransfer(item *transfer.OwnerTransfer) *transfer.OwnerTransfer {
	if item == nil {
		return nil
	}
	clone := *item
	clone.DeductionDetails = append([]transfer.Deduction(nil), item.DeductionDetails...)
	clone.History = append([]transfer.HistoryEntry(nil), item.History...)
	return &clone
}

func (r *chargeIdentityTransferRepo) Create(_ context.Context, item *transfer.OwnerTransfer) error {
	for _, existing := range r.items {
		if item.SourceChargeID != "" && existing.TenantID == item.TenantID && existing.SourceChargeID == item.SourceChargeID {
			return transfer.ErrTransferAlreadyExists
		}
		if item.SourceChargeID == "" && existing.SourceChargeID == "" && existing.TenantID == item.TenantID && existing.ContractID == item.ContractID && existing.ReferenceMonth == item.ReferenceMonth {
			return transfer.ErrTransferAlreadyExists
		}
	}
	r.items = append(r.items, cloneOwnerTransfer(item))
	return nil
}

func (r *chargeIdentityTransferRepo) GetByID(_ context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	for _, item := range r.items {
		if item.TenantID == tenantID && item.ID == id {
			return cloneOwnerTransfer(item), nil
		}
	}
	return nil, nil
}

func (r *chargeIdentityTransferRepo) GetByContractMonth(_ context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
	for _, item := range r.items {
		if item.TenantID == tenantID && item.ContractID == contractID && item.ReferenceMonth == referenceMonth {
			return cloneOwnerTransfer(item), nil
		}
	}
	return nil, nil
}

func (r *chargeIdentityTransferRepo) GetBySourceChargeID(_ context.Context, tenantID, sourceChargeID string) (*transfer.OwnerTransfer, error) {
	for _, item := range r.items {
		if item.TenantID == tenantID && item.SourceChargeID == sourceChargeID {
			return cloneOwnerTransfer(item), nil
		}
	}
	return nil, nil
}

func (r *chargeIdentityTransferRepo) GetLegacyByContractMonth(_ context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
	for _, item := range r.items {
		if item.SourceChargeID == "" && item.TenantID == tenantID && item.ContractID == contractID && item.ReferenceMonth == referenceMonth {
			return cloneOwnerTransfer(item), nil
		}
	}
	return nil, nil
}

func (r *chargeIdentityTransferRepo) ClaimLegacyForCharge(_ context.Context, claimed *transfer.OwnerTransfer) (bool, error) {
	for index, item := range r.items {
		if item.ID == claimed.ID && item.TenantID == claimed.TenantID && item.SourceChargeID == "" {
			r.items[index] = cloneOwnerTransfer(claimed)
			return true, nil
		}
	}
	return false, nil
}

func (r *chargeIdentityTransferRepo) ApplyDeductionIdempotent(
	_ context.Context,
	tenantID, contractID, referenceMonth string,
	detail transfer.Deduction,
) (*transfer.OwnerTransfer, bool, error) {
	if r.deductionClaims == nil {
		r.deductionClaims = make(map[string]string)
		r.deductionClaimDetails = make(map[string]transfer.Deduction)
	}
	claimKey := tenantID + "\x00" + detail.ReferenceID
	if transferID := r.deductionClaims[claimKey]; transferID != "" {
		claimed := r.deductionClaimDetails[claimKey]
		if claimed.Type != detail.Type || claimed.Amount != detail.Amount {
			return nil, false, fmt.Errorf("deduction reference %s reused with divergent payload", detail.ReferenceID)
		}
		for _, item := range r.items {
			if item.TenantID == tenantID && item.ID == transferID {
				return cloneOwnerTransfer(item), false, nil
			}
		}
	}
	for _, item := range r.items {
		if item.TenantID != tenantID {
			continue
		}
		for _, existing := range item.DeductionDetails {
			if existing.ReferenceID == detail.ReferenceID {
				if existing.Type != detail.Type || existing.Amount != detail.Amount {
					return nil, false, fmt.Errorf("deduction reference %s reused with divergent payload", detail.ReferenceID)
				}
				r.deductionClaims[claimKey] = item.ID
				r.deductionClaimDetails[claimKey] = existing
				return cloneOwnerTransfer(item), false, nil
			}
		}
	}

	selected := -1
	for index, item := range r.items {
		if item.TenantID != tenantID || item.ContractID != contractID || item.ReferenceMonth != referenceMonth || item.Status != transfer.StatusPending {
			continue
		}
		if selected < 0 || item.CreatedAt.Before(r.items[selected].CreatedAt) || (item.CreatedAt.Equal(r.items[selected].CreatedAt) && item.ID < r.items[selected].ID) {
			selected = index
		}
	}
	if selected < 0 {
		return nil, false, nil
	}
	chosen := cloneOwnerTransfer(r.items[selected])
	applyTransferDeduction(chosen, detail)
	r.items[selected] = cloneOwnerTransfer(chosen)
	r.deductionClaims[claimKey] = chosen.ID
	r.deductionClaimDetails[claimKey] = detail
	return chosen, true, nil
}

func (r *chargeIdentityTransferRepo) Update(_ context.Context, item *transfer.OwnerTransfer) error {
	for index, existing := range r.items {
		if existing.ID == item.ID && existing.TenantID == item.TenantID {
			r.items[index] = cloneOwnerTransfer(item)
			return nil
		}
	}
	return nil
}

func (r *chargeIdentityTransferRepo) UpdateIfVersion(_ context.Context, item *transfer.OwnerTransfer, expected time.Time) (bool, error) {
	for index, existing := range r.items {
		if existing.ID == item.ID && existing.TenantID == item.TenantID {
			if !existing.UpdatedAt.Equal(expected) {
				return false, nil
			}
			r.items[index] = cloneOwnerTransfer(item)
			return true, nil
		}
	}
	return false, nil
}

func (r *chargeIdentityTransferRepo) List(_ context.Context, _, _, _, _, _ string, _, _ int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *chargeIdentityTransferRepo) ListByOwnerLeadIDs(_ context.Context, _ string, _ []string, _ transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *chargeIdentityTransferRepo) UpdateStatus(_ context.Context, _, _ string, _ transfer.Status) error {
	return nil
}

func (r *chargeIdentityTransferRepo) Search(_ context.Context, _ string, _ transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *paymentGateTransferRepo) Create(_ context.Context, item *transfer.OwnerTransfer) error {
	r.createCalls++
	r.existing = item
	return nil
}

func (r *paymentGateTransferRepo) GetByID(_ context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	if r.existing != nil && r.existing.TenantID == tenantID && r.existing.ID == id {
		return r.existing, nil
	}
	return nil, nil
}

func (r *paymentGateTransferRepo) GetByContractMonth(_ context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
	r.lookupCalls++
	if r.existing != nil && r.existing.TenantID == tenantID && r.existing.ContractID == contractID && r.existing.ReferenceMonth == referenceMonth {
		return r.existing, nil
	}
	return nil, nil
}

func (r *paymentGateTransferRepo) Update(_ context.Context, item *transfer.OwnerTransfer) error {
	r.existing = item
	return nil
}

func (r *paymentGateTransferRepo) List(_ context.Context, _, _, _, _, _ string, _, _ int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *paymentGateTransferRepo) ListByOwnerLeadIDs(_ context.Context, _ string, _ []string, _ transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func (r *paymentGateTransferRepo) UpdateStatus(_ context.Context, _, _ string, _ transfer.Status) error {
	return nil
}

func (r *paymentGateTransferRepo) Search(_ context.Context, _ string, _ transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}

func newTransferGateCharge(t *testing.T, status charge.Status, paidCents *int64) *charge.Charge {
	t.Helper()
	c, err := charge.New(
		"contract-transfer",
		"payer-transfer",
		"owner-transfer",
		"property-transfer",
		"tenant-transfer",
		charge.TypeRent,
		"Aluguel",
		"2026-08",
		100,
		time.Date(2026, time.August, 10, 0, 0, 0, 0, time.UTC),
	)
	if err != nil {
		t.Fatalf("create charge fixture: %v", err)
	}
	c.ID = "charge-transfer"
	c.Status = status
	if paidCents != nil {
		paid := valueobjects.NewMoney(*paidCents)
		c.PaidAmount = &paid
	}
	return c
}

func centsPtr(value int64) *int64 { return &value }

func TestTransferServiceRejectsEveryNonFullyPaidCharge(t *testing.T) {
	tests := []struct {
		name      string
		status    charge.Status
		paidCents *int64
	}{
		{name: "pending", status: charge.StatusPending},
		{name: "partial state", status: charge.StatusPartiallyPaid, paidCents: centsPtr(4000)},
		{name: "paid state with short balance", status: charge.StatusPaid, paidCents: centsPtr(4000)},
		{name: "paid state without balance", status: charge.StatusPaid},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			repo := &paymentGateTransferRepo{}
			svc := NewTransferService(repo)
			c := newTransferGateCharge(t, tt.status, tt.paidCents)

			created, wasCreated, err := svc.EnsureMonthlyForChargePaid(context.Background(), c, 10)

			if err == nil {
				t.Fatal("expected fully-paid gate error")
			}
			if created != nil || wasCreated {
				t.Fatalf("non-fully-paid charge produced transfer: transfer=%+v created=%v", created, wasCreated)
			}
			if repo.lookupCalls != 0 || repo.createCalls != 0 {
				t.Fatalf("gate must reject before repository access, got lookups=%d creates=%d", repo.lookupCalls, repo.createCalls)
			}
		})
	}
}

func TestTransferChargeHookCreatesExactlyOnceOnlyAfterFullSettlement(t *testing.T) {
	repo := &paymentGateTransferRepo{}
	hook := NewTransferChargeHook(NewTransferService(repo), nil)

	partial := newTransferGateCharge(t, charge.StatusPartiallyPaid, centsPtr(4000))
	if err := hook.EnsureMonthlyForChargePaid(context.Background(), partial); err != nil {
		t.Fatalf("partial payment should be an intentional hook no-op: %v", err)
	}
	if repo.lookupCalls != 0 || repo.createCalls != 0 {
		t.Fatalf("partial payment reached transfer repository: lookups=%d creates=%d", repo.lookupCalls, repo.createCalls)
	}

	fullyPaid := newTransferGateCharge(t, charge.StatusPaid, centsPtr(10000))
	for attempt := 0; attempt < 2; attempt++ {
		if err := hook.EnsureMonthlyForChargePaid(context.Background(), fullyPaid); err != nil {
			t.Fatalf("fully-paid hook attempt %d: %v", attempt+1, err)
		}
	}

	if repo.createCalls != 1 {
		t.Fatalf("expected exactly one transfer across retry, got %d", repo.createCalls)
	}
	if repo.existing == nil {
		t.Fatal("expected fully-paid charge to create transfer")
	}
	if repo.existing.GrossRent != 100 || repo.existing.NetAmount != 100 {
		t.Fatalf("transfer must use the fully settled amount, got gross=%.2f net=%.2f", repo.existing.GrossRent, repo.existing.NetAmount)
	}
}

func newPaidSaleTransferCharge(t *testing.T, id string, amount float64) *charge.Charge {
	t.Helper()
	c, err := charge.New(
		"sale-contract",
		"sale-payer",
		"sale-owner",
		"sale-property",
		"sale-tenant",
		charge.TypeSale,
		"Parcela da venda",
		"2026-01",
		amount,
		time.Date(2026, time.January, 31, 0, 0, 0, 0, time.UTC),
	)
	if err != nil {
		t.Fatalf("create SALE charge fixture: %v", err)
	}
	c.ID = id
	c.Status = charge.StatusPaid
	paid := c.TotalAmount
	c.PaidAmount = &paid
	return c
}

func TestTransferServiceKeepsDistinctSameMonthSaleInstallmentsIdempotent(t *testing.T) {
	repo := &chargeIdentityTransferRepo{}
	svc := NewTransferService(repo)
	firstCharge := newPaidSaleTransferCharge(t, "sale-charge-1", 50)
	secondCharge := newPaidSaleTransferCharge(t, "sale-charge-2", 75)

	first, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), firstCharge, 10)
	if err != nil || !created {
		t.Fatalf("first installment: transfer=%+v created=%v err=%v", first, created, err)
	}
	firstRetry, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), firstCharge, 10)
	if err != nil || created || firstRetry.ID != first.ID {
		t.Fatalf("first retry was not canonical: first=%s retry=%+v created=%v err=%v", first.ID, firstRetry, created, err)
	}

	second, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), secondCharge, 10)
	if err != nil || !created {
		t.Fatalf("second installment: transfer=%+v created=%v err=%v", second, created, err)
	}
	secondRetry, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), secondCharge, 10)
	if err != nil || created || secondRetry.ID != second.ID {
		t.Fatalf("second retry was not canonical: second=%s retry=%+v created=%v err=%v", second.ID, secondRetry, created, err)
	}

	if len(repo.items) != 2 {
		t.Fatalf("same-month SALE installments collapsed: got %d transfers, want 2", len(repo.items))
	}
	if first.SourceChargeID != firstCharge.ID || second.SourceChargeID != secondCharge.ID {
		t.Fatalf("wrong source identities: first=%q second=%q", first.SourceChargeID, second.SourceChargeID)
	}
	if first.ReferenceMonth != second.ReferenceMonth || first.GrossRent != 50 || second.GrossRent != 75 {
		t.Fatalf("installment values/month diverged: first=%+v second=%+v", first, second)
	}
}

func TestTransferServiceClaimsLegacyMonthlyTransferForRentRetry(t *testing.T) {
	legacy := transfer.New(
		"contract-transfer",
		"owner-transfer",
		"property-transfer",
		"tenant-transfer",
		"2026-08",
		100,
		10,
		0,
		0,
		nil,
		"legacy monthly transfer",
	)
	repo := &chargeIdentityTransferRepo{items: []*transfer.OwnerTransfer{cloneOwnerTransfer(legacy)}}
	svc := NewTransferService(repo)
	c := newTransferGateCharge(t, charge.StatusPaid, centsPtr(10000))

	claimed, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), c, 10)
	if err != nil || created {
		t.Fatalf("legacy claim: transfer=%+v created=%v err=%v", claimed, created, err)
	}
	if claimed.ID != legacy.ID || claimed.SourceChargeID != c.ID || len(repo.items) != 1 {
		t.Fatalf("legacy row was not backfilled in place: claimed=%+v rows=%d", claimed, len(repo.items))
	}
	retry, created, err := svc.EnsureMonthlyForChargePaid(context.Background(), c, 10)
	if err != nil || created || retry.ID != legacy.ID || len(repo.items) != 1 {
		t.Fatalf("legacy retry was not canonical: retry=%+v created=%v err=%v rows=%d", retry, created, err, len(repo.items))
	}
}

func TestTransferServiceAppliesDeductionOnceToDeterministicSameMonthTransfer(t *testing.T) {
	baseTime := time.Date(2026, time.January, 1, 12, 0, 0, 0, time.UTC)
	later := transfer.New("sale-contract", "sale-owner", "sale-property", "sale-tenant", "2026-01", 75, 0, 0, 0, nil, "later installment")
	later.ID = "transfer-later"
	later.SourceChargeID = "sale-charge-2"
	later.CreatedAt = baseTime.Add(time.Hour)
	earlier := transfer.New("sale-contract", "sale-owner", "sale-property", "sale-tenant", "2026-01", 50, 0, 0, 0, nil, "earlier installment")
	earlier.ID = "transfer-earlier"
	earlier.SourceChargeID = "sale-charge-1"
	earlier.CreatedAt = baseTime
	// Deliberately reverse storage order: selection must use created_at/id,
	// never whichever row the database happens to return first.
	repo := &chargeIdentityTransferRepo{items: []*transfer.OwnerTransfer{cloneOwnerTransfer(later), cloneOwnerTransfer(earlier)}}
	svc := NewTransferService(repo)
	ctx := context.Background()

	if err := svc.ApplyDeduction(ctx, "sale-tenant", "sale-contract", "2026-01", "UTILITY", "Energia", "utility.ref-1", 12.50); err != nil {
		t.Fatalf("first deduction: %v", err)
	}
	storedEarlier, _ := repo.GetByID(ctx, "sale-tenant", earlier.ID)
	storedLater, _ := repo.GetByID(ctx, "sale-tenant", later.ID)
	if storedEarlier.OtherDeductions != 12.50 || len(storedEarlier.DeductionDetails) != 1 {
		t.Fatalf("oldest pending transfer did not receive deduction exactly once: %+v", storedEarlier)
	}
	if storedLater.OtherDeductions != 0 || len(storedLater.DeductionDetails) != 0 {
		t.Fatalf("later same-month installment was mutated: %+v", storedLater)
	}

	// Even after the canonical transfer advances, the same reference must not
	// migrate to the other pending installment on retry.
	for index, item := range repo.items {
		if item.ID == earlier.ID {
			repo.items[index].Status = transfer.StatusProcessed
		}
	}
	if err := svc.ApplyDeduction(ctx, "sale-tenant", "sale-contract", "2026-01", "UTILITY", "Energia retry", "utility.ref-1", 12.50); err != nil {
		t.Fatalf("idempotent retry after lifecycle advance: %v", err)
	}
	storedEarlier, _ = repo.GetByID(ctx, "sale-tenant", earlier.ID)
	storedLater, _ = repo.GetByID(ctx, "sale-tenant", later.ID)
	if storedEarlier.OtherDeductions != 12.50 || len(storedEarlier.DeductionDetails) != 1 || storedLater.OtherDeductions != 0 {
		t.Fatalf("retry duplicated or moved deduction: earlier=%+v later=%+v", storedEarlier, storedLater)
	}
	if err := svc.ApplyDeduction(ctx, "sale-tenant", "sale-contract", "2026-01", "UTILITY", "payload divergente", "utility.ref-1", 99); err == nil {
		t.Fatal("reusing deduction reference_id with a different amount must fail")
	}

	// A genuinely new reference safely selects the remaining PENDING row.
	if err := svc.ApplyDeduction(ctx, "sale-tenant", "sale-contract", "2026-01", "MAINTENANCE", "Reparo", "maintenance.ref-2", 7.50); err != nil {
		t.Fatalf("second distinct deduction: %v", err)
	}
	storedLater, _ = repo.GetByID(ctx, "sale-tenant", later.ID)
	if storedLater.MaintenanceDeductions != 7.50 || len(storedLater.DeductionDetails) != 1 {
		t.Fatalf("new reference did not select remaining pending transfer: %+v", storedLater)
	}
}

func TestTransferServiceDeductionKeepsLegacyRentCompatibility(t *testing.T) {
	legacy := transfer.New("rent-contract", "rent-owner", "rent-property", "rent-tenant", "2026-08", 100, 10, 0, 0, nil, "legacy RENT")
	legacy.ID = "legacy-rent-transfer"
	repo := &chargeIdentityTransferRepo{items: []*transfer.OwnerTransfer{cloneOwnerTransfer(legacy)}}
	svc := NewTransferService(repo)

	for attempt := 0; attempt < 2; attempt++ {
		if err := svc.ApplyDeduction(context.Background(), "rent-tenant", "rent-contract", "2026-08", "UTILITY", "Água", "utility.rent-1", 10); err != nil {
			t.Fatalf("legacy RENT attempt %d: %v", attempt+1, err)
		}
	}
	stored, _ := repo.GetByID(context.Background(), "rent-tenant", legacy.ID)
	if stored.SourceChargeID != "" || stored.OtherDeductions != 10 || len(stored.DeductionDetails) != 1 {
		t.Fatalf("legacy RENT deduction lost compatibility/idempotency: %+v", stored)
	}
}
