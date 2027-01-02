package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
)

func TestAllocatedPaymentJournalUsesTheSameEconomicAllocations(t *testing.T) {
	c := canonicalAllocatedRentCharge(t)
	allocator := NewEconomicAllocationService(fixedAllocationSettings{adminFeePct: 8})
	method, allocations, err := allocator.BuildPaymentAllocations(context.Background(), c, "payment-journal", 600000)
	if err != nil {
		t.Fatal(err)
	}
	paidAt := time.Date(2026, 8, 10, 12, 0, 0, 0, time.UTC)
	if _, err := c.ApplyPaymentWithAllocations("payment-journal", 6000, "PIX", paidAt, method, allocations); err != nil {
		t.Fatal(err)
	}

	entry, err := newAllocatedPaymentJournalEntry(c, &c.Payments[0])
	if err != nil {
		t.Fatalf("newAllocatedPaymentJournalEntry() error = %v", err)
	}
	if !entry.Balanced() || entry.OperationID != "payment-journal" || !entry.Date.Equal(paidAt) {
		t.Fatalf("unexpected journal header: %+v", entry)
	}
	if len(entry.Legs) != 5 {
		t.Fatalf("legs = %d, want cash + four allocation legs", len(entry.Legs))
	}
	if entry.Legs[0].Account != journal.AccountCash || entry.Legs[0].Direction != journal.Debit || entry.Legs[0].AmountCents != 600000 {
		t.Fatalf("cash leg = %+v", entry.Legs[0])
	}

	var ownerPayable, revenue int64
	for _, leg := range entry.Legs[1:] {
		if leg.Direction != journal.Credit || leg.AllocationID == "" || leg.ChargeItemID == "" || leg.BeneficiaryPartyID == "" || leg.RuleVersionID == "" {
			t.Fatalf("credit leg lost allocation traceability: %+v", leg)
		}
		switch leg.Account {
		case journal.AccountOwnerPayable:
			ownerPayable += leg.AmountCents
		case journal.AccountRevenue:
			revenue += leg.AmountCents
		default:
			t.Fatalf("unexpected account in canonical entry: %s", leg.Account)
		}
	}
	if ownerPayable != 560000 || revenue != 40000 {
		t.Fatalf("journal credits = owner %d revenue %d", ownerPayable, revenue)
	}
}

func TestJournalAccountForAllocationCoversEveryAllocationType(t *testing.T) {
	tests := map[charge.AllocationType]journal.Account{
		charge.AllocationTypeRevenue:           journal.AccountRevenue,
		charge.AllocationTypeOwnerPayable:      journal.AccountOwnerPayable,
		charge.AllocationTypeCommissionPayable: journal.AccountCommissionPayable,
		charge.AllocationTypePartnerPayable:    journal.AccountPartnerPayable,
		charge.AllocationTypeRoyaltyPayable:    journal.AccountRoyaltyPayable,
		charge.AllocationTypeTaxWithheld:       journal.AccountTaxWithheld,
		charge.AllocationTypeDepositPayable:    journal.AccountDepositPayable,
		charge.AllocationTypeInsurerPayable:    journal.AccountInsurerPayable,
	}
	for allocationType, want := range tests {
		got, err := journalAccountForAllocation(allocationType)
		if err != nil || got != want {
			t.Errorf("journalAccountForAllocation(%q) = (%q, %v), want %q", allocationType, got, err, want)
		}
	}
}

func TestAllocatedPaymentJournal_GuaranteeAccountsAndChartCodes(t *testing.T) {
	c, err := charge.NewWithLineItems(
		"contract-g", "payer-g", "owner-g", "property-g", "tenant-g",
		charge.TypeRent, "Aluguel com garantia", "2026-12", 3450, time.Now(),
		[]charge.LineItem{
			{Description: "Aluguel", AmountCents: 300000, SourceType: "rental_base", EconomicOwnerID: "owner-g", SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Seguro fiança", AmountCents: 25000, SourceType: "rental_bundled_item", SourceID: "seguro_fianca", EconomicOwnerID: "owner-g", SettlementMode: charge.SettlementModeDirectLiquidation, AllocationType: charge.AllocationTypeInsurerPayable, RuleVersionID: "r1"},
			{Description: "Caução", AmountCents: 15000, SourceType: "rental_bundled_item", SourceID: "caucao", EconomicOwnerID: "owner-g", SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
			{Description: "Comissão acessória", AmountCents: 5000, SourceType: "rental_bundled_item", SourceID: "guarantee_commission", EconomicOwnerID: "tenant-g", SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	allocator := NewEconomicAllocationService(fixedAllocationSettings{adminFeePct: 10})
	method, allocations, err := allocator.BuildPaymentAllocations(context.Background(), c, "pay-g", 345000)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.ApplyPaymentWithAllocations("pay-g", 3450, "PIX", time.Now().UTC(), method, allocations); err != nil {
		t.Fatal(err)
	}
	entry, err := newAllocatedPaymentJournalEntry(c, &c.Payments[0])
	if err != nil {
		t.Fatal(err)
	}
	var insurerCents, depositCents, guaranteeCommCents int64
	for _, leg := range entry.Legs[1:] {
		acct, ok := journal.ClassifyLegAccount(leg)
		if !ok {
			continue
		}
		switch acct.Code {
		case journal.CodeInsurerPayable:
			insurerCents += leg.AmountCents
		case journal.CodeDepositPayable:
			depositCents += leg.AmountCents
		case journal.CodeGuaranteeCommission:
			guaranteeCommCents += leg.AmountCents
		}
	}
	if insurerCents != 25000 || depositCents != 15000 || guaranteeCommCents != 5000 {
		t.Fatalf("unexpected guarantee ledger split: insurer=%d deposit=%d comm=%d", insurerCents, depositCents, guaranteeCommCents)
	}
	comp, err := derivePaidChargeTransferComposition(c, 10)
	if err != nil {
		t.Fatal(err)
	}
	// Only owner's rent (3000 - 10% admin fee = 2700) belongs to OwnerPayable.
	if comp.ownerPayableCents != 270000 {
		t.Fatalf("ownerPayableCents = %d, want 270000 (guarantee premiums/deposit must not enter OwnerBalance)", comp.ownerPayableCents)
	}
}

func TestAllocatedPaymentJournalPreservesRentalFundingPurposeAndCommissionLink(t *testing.T) {
	c, err := charge.NewWithLineItems(
		"contract-rent", "payer-rent", "owner-rent", "property-rent", "tenant-rent",
		charge.TypeRent, "Aluguel", "2026-08", 1000, time.Now(),
		[]charge.LineItem{{
			Description: "Aluguel", AmountCents: 100000, SourceType: "rental_base",
			EconomicOwnerID: "owner-rent", SettlementMode: charge.SettlementModeCollection,
		}},
	)
	if err != nil {
		t.Fatal(err)
	}
	itemID := c.LineItems[0].ID
	allocation, err := charge.NewAllocationWithPurpose(
		"payment-rent", itemID, c.TenantID, charge.AllocationTypeRevenue, 100000,
		"rule-rent", charge.AllocationPurposeRentalIntermediationBroker, "commission-rent",
	)
	if err != nil {
		t.Fatal(err)
	}
	payment := &charge.PaymentEntry{
		ID: "payment-rent", AmountCents: 100000, Method: "PIX", PaidAt: time.Now(),
		AllocationMethod: charge.AllocationMethodProportionalV1,
		Allocations:      []charge.Allocation{*allocation},
	}
	entry, err := newAllocatedPaymentJournalEntry(c, payment)
	if err != nil {
		t.Fatal(err)
	}
	if len(entry.Legs) != 2 || entry.Legs[1].AllocationPurpose != string(charge.AllocationPurposeRentalIntermediationBroker) || entry.Legs[1].RelatedEntityID != "commission-rent" {
		t.Fatalf("journal lost rental commission traceability: %+v", entry.Legs)
	}
}

func TestDerivePaidChargeTransferComposition_ManualItemizedRentWithDiscount(t *testing.T) {
	c, err := charge.NewWithLineItems(
		"contract-manual", "payer-manual", "owner-manual", "property-manual", "tenant-manual",
		charge.TypeRent, "QA Real Boleto Locação", "2026-12", 3500, time.Now(),
		[]charge.LineItem{
			{Description: "Aluguel base", AmountCents: 280000, SourceType: "manual", EconomicOwnerID: "owner-manual", SettlementMode: charge.SettlementModeCollection},
			{Description: "Condomínio", AmountCents: 55000, SourceType: "manual", EconomicOwnerID: "owner-manual", SettlementMode: charge.SettlementModeCollection},
			{Description: "IPTU", AmountCents: 15000, SourceType: "manual", EconomicOwnerID: "owner-manual", SettlementMode: charge.SettlementModeCollection},
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	c.Discount = valueobjects.NewMoney(10000)
	c.CalculateTotal()
	paid := valueobjects.NewMoney(340000)
	c.PaidAmount = &paid
	c.Status = charge.StatusPaid

	allocs := []struct {
		itemIdx int
		cents   int64
	}{
		{0, 272000},
		{1, 53429},
		{2, 14571},
	}
	payment := charge.PaymentEntry{
		ID:               "pay-manual-1",
		AmountCents:      340000,
		Method:           "PIX",
		PaidAt:           time.Now(),
		AllocationMethod: charge.AllocationMethodProportionalV1,
	}
	for _, spec := range allocs {
		a, err := charge.NewAllocation(payment.ID, c.LineItems[spec.itemIdx].ID, "owner-manual", charge.AllocationTypeOwnerPayable, spec.cents, "rule-manual")
		if err != nil {
			t.Fatal(err)
		}
		payment.Allocations = append(payment.Allocations, *a)
	}
	c.Payments = []charge.PaymentEntry{payment}

	comp, err := derivePaidChargeTransferComposition(c, 10)
	if err != nil {
		t.Fatalf("manual itemized RENT with discount should not fail: %v", err)
	}
	// With TransferService aligned to EconomicAllocationService.isRentBaseItem,
	// "Aluguel base" (source_type="manual") is recognized as the rent base
	// (272000 allocated net of discount) instead of folding condo+IPTU into GrossRent.
	if comp.grossRentCents != 272000 || comp.ownerPayableCents != 340000 || comp.adminFeeCents != 0 {
		t.Fatalf("unexpected manual itemized composition: %+v", comp)
	}
}
