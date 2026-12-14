package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/payout_order"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
	"github.com/stretchr/testify/require"
)

type reverseTestChargeRepo struct {
	*mockChargeRepo
}

func (r *reverseTestChargeRepo) UpdateIfVersion(_ context.Context, c *charge.Charge, _ time.Time) (bool, error) {
	c.UpdatedAt = time.Now().UTC().Truncate(time.Microsecond)
	r.ch = c
	for i := range r.charges {
		if r.charges[i].ID == c.ID {
			r.charges[i] = c
			return true, nil
		}
	}
	r.charges = append(r.charges, c)
	return true, nil
}

func newRentReverseFixture(t *testing.T, ownerShareCents, billCents int64) (
	*ChargeService,
	*reverseTestChargeRepo,
	*fakeJournalRepo,
	*chargeIdentityTransferRepo,
	*fakeManagedBillRepo,
	*saleFundingCommissionRepo,
	*saleFundingPayoutRepo,
	*rentalFundingConfigRepo,
	*charge.Charge,
) {
	t.Helper()
	tenantID := "tenant-rev"
	contractID := "contract-rev"
	chargeRepo := &reverseTestChargeRepo{mockChargeRepo: &mockChargeRepo{}}
	journalRepo := newFakeJournalRepo()
	journalSvc := NewJournalService(journalRepo)
	transferRepo := &chargeIdentityTransferRepo{}
	transferSvc := NewTransferService(transferRepo).WithJournalService(journalSvc)
	managedBillRepo := newFakeManagedBillRepo()
	managedBillSvc := NewManagedBillService(managedBillRepo, transferRepo).WithJournalService(journalSvc)
	hook := NewTransferChargeHook(transferSvc, nil).WithManagedBillService(managedBillSvc)

	commRepo := &saleFundingCommissionRepo{items: make(map[string]*commission.Commission)}
	payoutRepo := &saleFundingPayoutRepo{items: make(map[string]*payout_order.PayoutOrder)}
	cfgRepo := &rentalFundingConfigRepo{}

	dueDate := time.Date(2026, time.September, 10, 0, 0, 0, 0, time.UTC)
	cfg, err := rental_charge_config.New(
		tenantID, "prop-rev", contractID, "tenant-party-rev", "owner-rev",
		dueDate, dueDate.AddDate(1, 0, 0), dueDate,
		rental_charge_config.SameMonthProRata, 10, 300000,
	)
	require.NoError(t, err)
	cfg.FirstChargePaid = true

	comm := commission.NewWithRole("deal-rev", "broker-rev", contractID, "fechamento", 50, 500, tenantID)
	comm.ID = "comm-rev"
	comm.PayoutOrderID = "payout-rev"
	comm.PlanHash = "plan-rev"
	_, err = comm.EnableRentalFundingGate(50000)
	require.NoError(t, err)
	commRepo.items[comm.ID] = comm

	order, err := payout_order.New(tenantID, payout_order.SourceManual, contractID, payout_order.RecipientBroker, "broker-rev", "Corretor", 50000, "system")
	require.NoError(t, err)
	order.ID = "payout-rev"
	_, err = order.EnableRentalFundingGate(50000)
	require.NoError(t, err)
	payoutRepo.items[order.ID] = order

	cfg.IntermediationPlan = &rental_charge_config.IntermediationPlan{
		DealID:                    "deal-rev",
		PlanHash:                  "plan-rev",
		TotalAmountCents:          50000,
		AgencyRetainedTargetCents: 0,
		Shares: []rental_charge_config.IntermediationShare{
			{
				BrokerID:          "broker-rev",
				Role:              "fechamento",
				TargetAmountCents: 50000,
				CommissionID:      comm.ID,
				PayoutOrderID:     order.ID,
			},
		},
	}
	cfgRepo.item = cfg

	commSvc := NewCommissionService(commRepo)
	intermediationSvc := NewRentalIntermediationService(cfgRepo, commSvc, payoutRepo)

	totalCents := ownerShareCents + billCents
	items := []charge.LineItem{
		{
			ID:              "item-base",
			Description:     "Aluguel mensal",
			AmountCents:     ownerShareCents,
			SourceType:      "rental_base",
			EconomicOwnerID: "owner-rev",
			SettlementMode:  charge.SettlementModeCollection,
			AllocationType:  charge.AllocationTypeOwnerPayable,
			RuleVersionID:   "rule-rev",
		},
	}
	if billCents > 0 {
		items = append(items, charge.LineItem{
			ID:              "item-bill",
			Description:     "Seguro incêndio",
			CreditorName:    "Seguradora",
			AmountCents:     billCents,
			SourceType:      "rental_bundled_item",
			SourceID:        "seguro_incendio",
			EconomicOwnerID: "owner-rev",
			SettlementMode:  charge.SettlementModeDirectLiquidation,
			AllocationType:  charge.AllocationTypeOwnerPayable,
			RuleVersionID:   "rule-rev",
		})
	}
	c, err := charge.NewWithLineItems(
		contractID, "tenant-party-rev", "owner-rev", "prop-rev", tenantID,
		charge.TypeRent, "Aluguel 09/2026", "2026-09", float64(totalCents)/100, dueDate, items,
	)
	require.NoError(t, err)
	c.ID = "ch-rev-1"
	chargeRepo.ch = c
	chargeRepo.charges = []*charge.Charge{c}

	svc := NewChargeService(chargeRepo, cfgRepo)
	svc.SetPaymentJournal(journalSvc)
	svc.SetTransferHook(hook)
	svc.SetRentalIntermediation(intermediationSvc)
	svc.SetPaymentAllocationResolver(NewEconomicAllocationService(fixedAllocationSettings{adminFeePct: 10}).WithRentalIntermediation(intermediationSvc))

	paid, err := svc.MarkPaidIdempotent(context.Background(), tenantID, c.ID, "PIX", float64(totalCents)/100, "pay-rev-1", dueDate)
	require.NoError(t, err)
	require.Equal(t, charge.StatusPaid, paid.Status)

	return svc, chargeRepo, journalRepo, transferRepo, managedBillRepo, commRepo, payoutRepo, cfgRepo, paid
}

func TestChargeService_ReverseRentalChargeCascadesSafely(t *testing.T) {
	svc, chargeRepo, journalRepo, transferRepo, billRepo, commRepo, payoutRepo, cfgRepo, paid := newRentReverseFixture(t, 200000, 10000)

	// Verify pre-conditions created by MarkPaid.
	journalSourceID := events.DeriveNotificationID("charge.payment.journal", paid.TenantID, paid.ID, "pay-rev-1")
	origJournal := journalRepo.bySource[journalSourceID]
	require.NotNil(t, origJournal)
	require.Equal(t, journal.StatusPosted, origJournal.Status)
	require.Equal(t, payout_order.StatusPendingReview, payoutRepo.items["payout-rev"].Status)
	require.Equal(t, int64(50000), commRepo.items["comm-rev"].FundedAmountCents)
	require.True(t, cfgRepo.item.FirstChargePaid)

	reversed, err := svc.Reverse(context.Background(), paid.TenantID, paid.ID, "pagamento estornado pelo banco")
	require.NoError(t, err)
	require.Equal(t, charge.StatusReversed, reversed.Status)
	require.Equal(t, charge.StatusReversed, chargeRepo.ch.Status)

	// Managed bill & owner transfer are cancelled.
	bills, _, err := billRepo.List(context.Background(), paid.TenantID, managed_bill.Filter{ContractID: paid.ContractID, Limit: 20})
	require.NoError(t, err)
	require.Len(t, bills, 1)
	require.Equal(t, managed_bill.StatusCancelled, bills[0].Status)

	tr, err := transferRepo.GetBySourceChargeID(context.Background(), paid.TenantID, paid.ID)
	require.NoError(t, err)
	require.NotNil(t, tr)
	require.Equal(t, transfer.StatusCancelled, tr.Status)

	// Payment journal is reversed cleanly.
	require.Equal(t, journal.StatusReversed, journalRepo.byID[origJournal.ID].Status)

	// Intermediation funding rolled back cleanly across config, commission and payout order.
	require.Empty(t, cfgRepo.item.IntermediationPlan.FundingEntries)
	require.Equal(t, int64(0), cfgRepo.item.IntermediationPlan.Shares[0].FundedAmountCents)
	require.Equal(t, int64(0), commRepo.items["comm-rev"].FundedAmountCents)
	require.Equal(t, int64(0), payoutRepo.items["payout-rev"].FundedAmountCents)
	require.Equal(t, payout_order.StatusDraft, payoutRepo.items["payout-rev"].Status)
	require.False(t, cfgRepo.item.FirstChargePaid)
}

func TestChargeService_ReverseFailsClosedOnSettledDownstream(t *testing.T) {
	t.Run("processed_transfer", func(t *testing.T) {
		svc, chargeRepo, journalRepo, transferRepo, _, _, _, _, paid := newRentReverseFixture(t, 200000, 10000)
		transferRepo.items[0].Status = transfer.StatusProcessed
		transferRepo.items[0].SettledWithoutBalance = false

		_, err := svc.Reverse(context.Background(), paid.TenantID, paid.ID, "estorno bloqueado")
		require.ErrorIs(t, err, charge.ErrInvalidState)
		require.Equal(t, charge.StatusPaid, chargeRepo.ch.Status)
		journalSourceID := events.DeriveNotificationID("charge.payment.journal", paid.TenantID, paid.ID, "pay-rev-1")
		require.Equal(t, journal.StatusPosted, journalRepo.bySource[journalSourceID].Status)
	})

	t.Run("paid_managed_bill", func(t *testing.T) {
		svc, chargeRepo, journalRepo, transferRepo, billRepo, _, _, _, paid := newRentReverseFixture(t, 200000, 10000)
		for k, b := range billRepo.byID {
			b.Status = managed_bill.StatusPaid
			billRepo.byID[k] = b
		}

		_, err := svc.Reverse(context.Background(), paid.TenantID, paid.ID, "estorno com conta paga")
		require.ErrorIs(t, err, charge.ErrInvalidState)
		require.Equal(t, charge.StatusPaid, chargeRepo.ch.Status)
		require.Equal(t, transfer.StatusPending, transferRepo.items[0].Status)
		journalSourceID := events.DeriveNotificationID("charge.payment.journal", paid.TenantID, paid.ID, "pay-rev-1")
		require.Equal(t, journal.StatusPosted, journalRepo.bySource[journalSourceID].Status)
	})

	t.Run("approved_payout_order", func(t *testing.T) {
		svc, chargeRepo, journalRepo, transferRepo, billRepo, commRepo, payoutRepo, _, paid := newRentReverseFixture(t, 200000, 10000)
		payoutRepo.items["payout-rev"].Status = payout_order.StatusApproved

		_, err := svc.Reverse(context.Background(), paid.TenantID, paid.ID, "estorno com ordem aprovada")
		require.ErrorIs(t, err, charge.ErrInvalidState)
		require.Equal(t, charge.StatusPaid, chargeRepo.ch.Status)
		require.Equal(t, transfer.StatusPending, transferRepo.items[0].Status)
		for _, b := range billRepo.byID {
			require.Equal(t, managed_bill.StatusReserved, b.Status)
		}
		require.Equal(t, int64(50000), commRepo.items["comm-rev"].FundedAmountCents)
		journalSourceID := events.DeriveNotificationID("charge.payment.journal", paid.TenantID, paid.ID, "pay-rev-1")
		require.Equal(t, journal.StatusPosted, journalRepo.bySource[journalSourceID].Status)
	})
}

func TestChargeService_ReverseSettledWithoutBalanceTransferReopensAndCancels(t *testing.T) {
	// rental_base = 100000 -> 10% adminFee (10000) + intermediation (50000) -> 40000 owner share,
	// with a 10000 direct-liquidation bill; mark SettledWithoutBalance so reversal reopens & cancels cleanly.
	svc, chargeRepo, journalRepo, transferRepo, billRepo, _, _, _, paid := newRentReverseFixture(t, 100000, 10000)
	transferRepo.items[0].Status = transfer.StatusProcessed
	transferRepo.items[0].SettledWithoutBalance = true
	now := time.Now().UTC()
	transferRepo.items[0].ProcessedAt = &now
	transferRepo.items[0].NetAmount = 0

	reversed, err := svc.Reverse(context.Background(), paid.TenantID, paid.ID, "estorno de cobrança sem saldo a repassar")
	require.NoError(t, err)
	require.Equal(t, charge.StatusReversed, reversed.Status)
	require.Equal(t, charge.StatusReversed, chargeRepo.ch.Status)
	require.Equal(t, transfer.StatusCancelled, transferRepo.items[0].Status)
	for _, b := range billRepo.byID {
		require.Equal(t, managed_bill.StatusCancelled, b.Status)
	}
	journalSourceID := events.DeriveNotificationID("charge.payment.journal", paid.TenantID, paid.ID, "pay-rev-1")
	require.Equal(t, journal.StatusReversed, journalRepo.bySource[journalSourceID].Status)
}

func TestChargeService_ReverseSaleChargeRevertsCommissionFundingAndPartiallyPaid(t *testing.T) {
	f := newSaleFundingFixture(t, 30000, 20000)
	c := newSaleFundingCharge(t, "sale-ch-rev", "2026-09")
	chargeRepo := &reverseTestChargeRepo{mockChargeRepo: &mockChargeRepo{ch: c, charges: []*charge.Charge{c}}}
	journalRepo := newFakeJournalRepo()
	journalSvc := NewJournalService(journalRepo)
	svc := NewChargeService(chargeRepo, nil).WithSaleCommissionFunding(f.service)
	svc.SetPaymentJournal(journalSvc)
	svc.SetPaymentAllocationResolver(NewEconomicAllocationService(nil))

	partial, err := svc.MarkPaidIdempotent(context.Background(), c.TenantID, c.ID, "PIX", 400, "sale-partial-1", f.paidAt)
	require.NoError(t, err)
	require.Equal(t, charge.StatusPartiallyPaid, partial.Status)
	require.Equal(t, int64(6000), f.commissions.items["commission-a"].FundedAmountCents)
	require.Equal(t, int64(4000), f.commissions.items["commission-b"].FundedAmountCents)

	reversed, err := svc.Reverse(context.Background(), partial.TenantID, partial.ID, "estorno parcial da venda")
	require.NoError(t, err)
	require.Equal(t, charge.StatusReversed, reversed.Status)
	require.Equal(t, int64(0), f.commissions.items["commission-a"].FundedAmountCents)
	require.Equal(t, int64(0), f.commissions.items["commission-b"].FundedAmountCents)
	require.Equal(t, int64(0), f.payouts.items["payout-a"].FundedAmountCents)
	require.Equal(t, payout_order.StatusDraft, f.payouts.items["payout-b"].Status)
	journalSourceID := events.DeriveNotificationID("charge.payment.journal", partial.TenantID, partial.ID, "sale-partial-1")
	require.Equal(t, journal.StatusReversed, journalRepo.bySource[journalSourceID].Status)

	// Pending charge still returns ErrInvalidState on Reverse.
	pending, err := charge.New("c-1", "p-1", "o-1", "prop-1", "t-1", charge.TypeRent, "Pendente", "2026-10", 100, f.paidAt)
	require.NoError(t, err)
	require.ErrorIs(t, pending.Reverse("no-op"), charge.ErrInvalidState)
	_ = valueobjects.NewMoneyFromFloat
}
