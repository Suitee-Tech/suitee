package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
)

func TestOverdueItemizedChargeFullSettlement(t *testing.T) {
	c := &charge.Charge{
		ID:            "chg-overdue-itemized",
		TenantID:      "tenant-1",
		ContractID:    "ctr-1",
		OwnerID:       "owner-1",
		TenantPartyID: "payer-1",
		PropertyID:    "prop-1",
		Type:          charge.TypeRent,
		Status:        charge.StatusOverdue,
		Amount:        valueobjects.NewMoney(300000),
		LateFee:       valueobjects.NewMoney(6000),
		Interest:      valueobjects.NewMoney(1500),
		TotalAmount:   valueobjects.NewMoney(307500),
		LineItems: []charge.LineItem{
			{
				ID:              "li-rent",
				Description:     "Aluguel",
				AmountCents:     250000,
				SourceType:      "manual",
				EconomicOwnerID: "owner-1",
				SettlementMode:  charge.SettlementModeCollection,
			},
			{
				ID:              "li-condo",
				Description:     "Condomínio",
				AmountCents:     50000,
				SourceType:      "manual",
				EconomicOwnerID: "owner-1",
				SettlementMode:  charge.SettlementModeCollection,
			},
		},
	}

	svc := NewEconomicAllocationService(nil).WithRentalConfigLookup(&stubRentalCfgLookup{
		cfg: &rental_charge_config.RentalChargeConfig{
			ContractID:         "ctr-1",
			AdminFeePercent:    10,
			AdminFeeConfigured: true,
		},
	})
	paidAt := time.Date(2027, time.January, 1, 15, 0, 0, 0, time.UTC)

	method, allocs, err := svc.BuildPaymentAllocations(context.Background(), c, "pmt-1", 307500)
	if err != nil {
		t.Fatalf("BuildPaymentAllocations overdue full pay: %v", err)
	}
	if _, err := c.ApplyPaymentWithAllocations("pmt-1", 3075.00, "PIX", paidAt, method, allocs); err != nil {
		t.Fatalf("ApplyPaymentWithAllocations must accept late fee/interest surplus: %v", err)
	}
	if c.Status != charge.StatusPaid {
		t.Fatalf("status = %s, want PAID", c.Status)
	}
	var surplus int64
	for _, a := range allocs {
		if a.Purpose == charge.AllocationPurposeLateFeeInterest {
			surplus += a.AmountCents
		}
	}
	if surplus != 7500 {
		t.Fatalf("late fee/interest surplus = %d, want 7500", surplus)
	}
}

func TestOverdueItemizedChargeRejectsExcessBeyondFees(t *testing.T) {
	c := &charge.Charge{
		ID:          "chg-overflow",
		TenantID:    "tenant-1",
		OwnerID:     "owner-1",
		Type:        charge.TypeRent,
		Status:      charge.StatusOverdue,
		Amount:      valueobjects.NewMoney(100000),
		LateFee:     valueobjects.NewMoney(2000),
		TotalAmount: valueobjects.NewMoney(102000),
		LineItems: []charge.LineItem{
			{ID: "li-1", Description: "Aluguel", AmountCents: 100000, EconomicOwnerID: "owner-1"},
		},
	}
	alloc, err := charge.NewAllocationWithPurpose("pmt-bad", "li-1", "owner-1", charge.AllocationTypeOwnerPayable, 2500, "r1", charge.AllocationPurposeLateFeeInterest, "")
	if err != nil {
		t.Fatalf("NewAllocationWithPurpose: %v", err)
	}
	base, err := charge.NewAllocationWithPurpose("pmt-bad", "li-1", "owner-1", charge.AllocationTypeOwnerPayable, 99500, "r1", "", "")
	if err != nil {
		t.Fatalf("NewAllocationWithPurpose base: %v", err)
	}
	_, err = c.ApplyPaymentWithAllocations("pmt-bad", 1020.00, "PIX", time.Now().UTC(), charge.AllocationMethodProportionalV1, []charge.Allocation{*base, *alloc})
	if err == nil {
		t.Fatal("expected surplus beyond LateFee+Interest to be rejected")
	}
}
