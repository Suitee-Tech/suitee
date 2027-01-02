package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

type stubRentalCfgLookup struct {
	cfg *rental_charge_config.RentalChargeConfig
}

func (s *stubRentalCfgLookup) GetByContractID(context.Context, string, string) (*rental_charge_config.RentalChargeConfig, error) {
	return s.cfg, nil
}

func newManualItemizedRentCharge(scope string) *charge.Charge {
	return &charge.Charge{
		ID:            "chg-21c1",
		TenantID:      "tenant-1",
		ContractID:    "ctr-1",
		OwnerID:       "owner-1",
		TenantPartyID: "payer-1",
		PropertyID:    "prop-1",
		Type:          charge.TypeRent,
		Status:        charge.StatusPending,
		Amount:        valueobjects.NewMoney(350000),
		Discount:      valueobjects.NewMoney(10000),
		TotalAmount:   valueobjects.NewMoney(340000),
		DiscountScope: scope,
		LineItems: []charge.LineItem{
			{ID: "li-rent", Description: "Aluguel base", AmountCents: 280000, SourceType: "manual", EconomicOwnerID: "owner-1", SettlementMode: charge.SettlementModeCollection},
			{ID: "li-condo", Description: "Condomínio", AmountCents: 55000, SourceType: "manual", EconomicOwnerID: "owner-1", SettlementMode: charge.SettlementModeDirectLiquidation},
			{ID: "li-iptu", Description: "IPTU", AmountCents: 15000, SourceType: "manual", EconomicOwnerID: "owner-1", SettlementMode: charge.SettlementModeDirectLiquidation},
		},
	}
}

func TestManualItemizedRent_AdminFeeAndDiscountScope(t *testing.T) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ContractID:         "ctr-1",
		AdminFeePercent:    10,
		AdminFeeConfigured: true,
	}
	svc := NewEconomicAllocationService(nil).WithRentalConfigLookup(&stubRentalCfgLookup{cfg: cfg})

	t.Run("rent_only discount keeps condo and iptu intact and applies 10% admin fee", func(t *testing.T) {
		c := newManualItemizedRentCharge(charge.DiscountScopeRentOnly)
		_, allocs, err := svc.BuildPaymentAllocations(context.Background(), c, "pmt-1", 340000)
		if err != nil {
			t.Fatalf("BuildPaymentAllocations: %v", err)
		}
		var revenue, ownerRent, condo, iptu int64
		rentID, condoID, iptuID := c.LineItems[0].ID, c.LineItems[1].ID, c.LineItems[2].ID
		for _, a := range allocs {
			switch {
			case a.AllocationType == charge.AllocationTypeRevenue && a.Purpose == charge.AllocationPurposeAdminFee:
				revenue += a.AmountCents
			case a.ChargeItemID == rentID && a.AllocationType == charge.AllocationTypeOwnerPayable:
				ownerRent += a.AmountCents
			case a.ChargeItemID == condoID:
				condo += a.AmountCents
			case a.ChargeItemID == iptuID:
				iptu += a.AmountCents
			}
		}
		if revenue != 27000 || ownerRent != 243000 || condo != 55000 || iptu != 15000 {
			t.Fatalf("got rev=%d ownerRent=%d condo=%d iptu=%d, want 27000/243000/55000/15000", revenue, ownerRent, condo, iptu)
		}
	})

	t.Run("proportional discount still applies 10% admin fee to proportional rent share", func(t *testing.T) {
		c := newManualItemizedRentCharge(charge.DiscountScopeProportional)
		_, allocs, err := svc.BuildPaymentAllocations(context.Background(), c, "pmt-2", 340000)
		if err != nil {
			t.Fatalf("BuildPaymentAllocations: %v", err)
		}
		var revenue, condo, iptu int64
		condoID, iptuID := c.LineItems[1].ID, c.LineItems[2].ID
		for _, a := range allocs {
			if a.AllocationType == charge.AllocationTypeRevenue && a.Purpose == charge.AllocationPurposeAdminFee {
				revenue += a.AmountCents
			}
			if a.ChargeItemID == condoID {
				condo += a.AmountCents
			}
			if a.ChargeItemID == iptuID {
				iptu += a.AmountCents
			}
		}
		if revenue != 27200 || condo != 53429 || iptu != 14571 {
			t.Fatalf("got rev=%d condo=%d iptu=%d, want 27200/53429/14571", revenue, condo, iptu)
		}
	})
}

func TestTransferChargeHook_SkipsUnallocatedManualSale(t *testing.T) {
	ts := NewTransferService(nil)
	hook := NewTransferChargeHook(ts, nil)
	paid := valueobjects.NewMoney(5000000)
	c := &charge.Charge{
		ID:          "chg-sale-manual",
		TenantID:    "tenant-1",
		ContractID:  "ctr-sale",
		OwnerID:     "owner-1",
		Type:        charge.TypeSale,
		Status:      charge.StatusPaid,
		Amount:      paid,
		TotalAmount: paid,
		PaidAmount:  &paid,
		Payments: []charge.PaymentEntry{
			{ID: "pmt-1", AmountCents: 5000000, Method: "pix", PaidAt: time.Now().UTC()},
		},
	}
	// If hook attempted to create a transfer with nil repo it would panic/error;
	// returning nil confirms unallocated manual SALE skips auto 100% transfer.
	if err := hook.EnsureMonthlyForChargePaid(context.Background(), c); err != nil {
		t.Fatalf("expected nil for unallocated manual SALE, got %v", err)
	}
}

func TestCalculateLateFeesWithLocation_UsesNetPrincipalAndTenantTZ(t *testing.T) {
	loc, _ := time.LoadLocation("America/Sao_Paulo")
	due := time.Date(2027, 1, 10, 12, 0, 0, 0, time.UTC)
	paid := valueobjects.NewMoney(30000)
	c := &charge.Charge{
		Status:     charge.StatusPartiallyPaid,
		DueDate:    due,
		Amount:     valueobjects.NewMoney(100000),
		Discount:   valueobjects.NewMoney(10000),
		PaidAmount: &paid,
	}
	// 22:30 BRT on due day -> 0 overdue days, no fee.
	c.CalculateLateFeesWithLocation(time.Date(2027, 1, 11, 1, 30, 0, 0, time.UTC), loc, 2, 1)
	if c.LateFee.Cents() != 0 || c.Interest.Cents() != 0 {
		t.Fatalf("expected zero fees on due day in BRT, got late=%d int=%d", c.LateFee.Cents(), c.Interest.Cents())
	}
	// 3 days overdue -> net principal = 1000 - 100 - 300 = 600 -> 2% = 12.00 (1200 cents)
	c.CalculateLateFeesWithLocation(time.Date(2027, 1, 13, 15, 0, 0, 0, time.UTC), loc, 2, 3)
	if c.LateFee.Cents() != 1200 {
		t.Fatalf("LateFee = %d cents, want 1200 (2%% of net 600)", c.LateFee.Cents())
	}
	// 3% monthly / 30 * 3 days = 0.3% of 600 = 1.80 (180 cents)
	if c.Interest.Cents() != 180 {
		t.Fatalf("Interest = %d cents, want 180", c.Interest.Cents())
	}
}

func TestNewAllocatedPaymentJournalEntry_RecordsGatewayFee(t *testing.T) {
	c := &charge.Charge{
		ID:         "chg-gw-fee",
		TenantID:   "tenant-1",
		ContractID: "ctr-1",
		Type:       charge.TypeRent,
		LineItems:  []charge.LineItem{{ID: "li-1", AmountCents: 10000}},
	}
	alloc, err := charge.NewAllocation("pmt-1", "li-1", "owner-1", charge.AllocationTypeOwnerPayable, 10000, "r1")
	if err != nil {
		t.Fatalf("NewAllocation: %v", err)
	}
	payment := &charge.PaymentEntry{
		ID:               "pmt-1",
		AmountCents:      10000,
		Method:           "PIX",
		PaidAt:           time.Now().UTC(),
		Source:           "gateway",
		GatewayFeeCents:  199,
		AllocationMethod: charge.AllocationMethodProportionalV1,
		Allocations:      []charge.Allocation{*alloc},
	}
	entry, err := newAllocatedPaymentJournalEntry(c, payment)
	if err != nil {
		t.Fatalf("newAllocatedPaymentJournalEntry: %v", err)
	}
	var cashDebit, expenseDebit, totalCredit int64
	for _, leg := range entry.Legs {
		if leg.Direction == journal.Debit && leg.Account == journal.AccountCash {
			cashDebit += leg.AmountCents
		}
		if leg.Direction == journal.Debit && leg.Account == journal.AccountExpense {
			expenseDebit += leg.AmountCents
		}
		if leg.Direction == journal.Credit {
			totalCredit += leg.AmountCents
		}
	}
	if cashDebit != 9801 || expenseDebit != 199 || totalCredit != 10000 {
		t.Fatalf("got cash=%d expense=%d credit=%d, want 9801/199/10000", cashDebit, expenseDebit, totalCredit)
	}
}
