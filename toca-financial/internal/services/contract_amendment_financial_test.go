package services_test

import (
	"context"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/payout_order"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan_draft"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type amendmentRentalRepo struct {
	byID map[string]*rental.Rental
}

func newAmendmentRentalRepo(initial ...*rental.Rental) *amendmentRentalRepo {
	r := &amendmentRentalRepo{byID: make(map[string]*rental.Rental)}
	for _, item := range initial {
		if item != nil {
			copyItem := *item
			r.byID[item.ID] = &copyItem
		}
	}
	return r
}

func (r *amendmentRentalRepo) Create(_ context.Context, item *rental.Rental) error {
	copyItem := *item
	r.byID[item.ID] = &copyItem
	return nil
}
func (r *amendmentRentalRepo) CreateInTx(ctx context.Context, _ *sqlx.Tx, item *rental.Rental) error {
	return r.Create(ctx, item)
}
func (r *amendmentRentalRepo) GetByID(_ context.Context, tenantID, id string) (*rental.Rental, error) {
	item := r.byID[id]
	if item == nil || item.TenantID != tenantID {
		return nil, nil
	}
	copyItem := *item
	return &copyItem, nil
}
func (r *amendmentRentalRepo) GetByDealID(_ context.Context, tenantID, dealID string) (*rental.Rental, error) {
	for _, item := range r.byID {
		if item.TenantID == tenantID && item.DealID == dealID {
			copyItem := *item
			return &copyItem, nil
		}
	}
	return nil, nil
}
func (r *amendmentRentalRepo) GetByContractID(_ context.Context, tenantID, contractID string) (*rental.Rental, error) {
	for _, item := range r.byID {
		if item.TenantID == tenantID && item.HasContractID(contractID) {
			copyItem := *item
			return &copyItem, nil
		}
	}
	return nil, nil
}
func (r *amendmentRentalRepo) ListByLeadID(_ context.Context, _ string, _ string, _ rental.LeadRole) ([]*rental.Rental, error) {
	return nil, nil
}
func (r *amendmentRentalRepo) ListForLeadIDs(_ context.Context, _ string, _ []string) ([]*rental.Rental, error) {
	return nil, nil
}
func (r *amendmentRentalRepo) ListByPropertyID(_ context.Context, _ string, _ string) ([]*rental.Rental, error) {
	return nil, nil
}
func (r *amendmentRentalRepo) Update(_ context.Context, item *rental.Rental) error {
	copyItem := *item
	r.byID[item.ID] = &copyItem
	return nil
}

type amendmentConfigRepo struct {
	byContract map[string]*rental_charge_config.RentalChargeConfig
}

func newAmendmentConfigRepo(initial ...*rental_charge_config.RentalChargeConfig) *amendmentConfigRepo {
	r := &amendmentConfigRepo{byContract: make(map[string]*rental_charge_config.RentalChargeConfig)}
	for _, cfg := range initial {
		if cfg != nil {
			copyCfg := *cfg
			r.byContract[cfg.ContractID] = &copyCfg
		}
	}
	return r
}

func (r *amendmentConfigRepo) Create(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	if _, exists := r.byContract[cfg.ContractID]; exists {
		return rental_charge_config.ErrAlreadyExists
	}
	copyCfg := *cfg
	r.byContract[cfg.ContractID] = &copyCfg
	return nil
}
func (r *amendmentConfigRepo) GetByID(_ context.Context, tenantID, id string) (*rental_charge_config.RentalChargeConfig, error) {
	for _, cfg := range r.byContract {
		if cfg.TenantID == tenantID && cfg.ID == id {
			copyCfg := *cfg
			return &copyCfg, nil
		}
	}
	return nil, nil
}
func (r *amendmentConfigRepo) GetByContractID(_ context.Context, tenantID, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	cfg := r.byContract[contractID]
	if cfg == nil || cfg.TenantID != tenantID {
		return nil, nil
	}
	copyCfg := *cfg
	return &copyCfg, nil
}
func (r *amendmentConfigRepo) Update(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	copyCfg := *cfg
	r.byContract[cfg.ContractID] = &copyCfg
	return nil
}
func (r *amendmentConfigRepo) Delete(_ context.Context, tenantID, id string) error { return nil }

type amendmentChargeRepo struct {
	charges []*charge.Charge
}

func (r *amendmentChargeRepo) Create(_ context.Context, c *charge.Charge) error {
	for _, existing := range r.charges {
		if existing.SourceEventID != "" && existing.SourceEventID == c.SourceEventID {
			return charge.ErrChargeAlreadyExists
		}
	}
	copyCh := *c
	r.charges = append(r.charges, &copyCh)
	return nil
}
func (r *amendmentChargeRepo) GetByID(_ context.Context, tenantID, id string) (*charge.Charge, error) {
	for _, c := range r.charges {
		if c.TenantID == tenantID && c.ID == id {
			copyCh := *c
			return &copyCh, nil
		}
	}
	return nil, nil
}
func (r *amendmentChargeRepo) GetBySourceEventID(_ context.Context, tenantID, sourceEventID string) (*charge.Charge, error) {
	for _, c := range r.charges {
		if c.TenantID == tenantID && c.SourceEventID == sourceEventID {
			copyCh := *c
			return &copyCh, nil
		}
	}
	return nil, nil
}
func (r *amendmentChargeRepo) Update(_ context.Context, c *charge.Charge) error {
	for i, existing := range r.charges {
		if existing.ID == c.ID {
			copyCh := *c
			r.charges[i] = &copyCh
			return nil
		}
	}
	return nil
}
func (r *amendmentChargeRepo) Delete(_ context.Context, _ string) error { return nil }
func (r *amendmentChargeRepo) List(_ context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	var out []*charge.Charge
	for _, c := range r.charges {
		if tenantID != "" && c.TenantID != tenantID {
			continue
		}
		if contractID != "" && c.ContractID != contractID {
			continue
		}
		if status != "" && string(c.Status) != status {
			continue
		}
		if referenceMonth != "" && c.ReferenceMonth != referenceMonth {
			continue
		}
		copyCh := *c
		out = append(out, &copyCh)
	}
	return out, int64(len(out)), nil
}
func (r *amendmentChargeRepo) ListByPartyIDs(context.Context, string, []string, string, string, int64, int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (r *amendmentChargeRepo) ListByLeadIDs(context.Context, string, []string, string, string, int64, int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (r *amendmentChargeRepo) Search(_ context.Context, tenantID string, f charge.SearchFilter) ([]*charge.Charge, int64, error) {
	var out []*charge.Charge
	for _, c := range r.charges {
		if tenantID != "" && c.TenantID != tenantID {
			continue
		}
		if f.DealID != "" && c.DealID != f.DealID && c.ContractID != f.DealID {
			continue
		}
		if f.Status != "" && string(c.Status) != f.Status {
			continue
		}
		copyCh := *c
		out = append(out, &copyCh)
	}
	return out, int64(len(out)), nil
}
func (r *amendmentChargeRepo) ListOverdue(context.Context, string) ([]*charge.Charge, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) AgingReport(context.Context, string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) GetDelinquencyStats(context.Context, string) (*charge.DelinquencyStats, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) BulkUpdateStatus(context.Context, string, []string, charge.Status) error {
	return nil
}
func (r *amendmentChargeRepo) ListByIDs(context.Context, string, []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) ListPendingPastDue(context.Context, string) ([]*charge.Charge, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) ListDistinctTenantIDs(context.Context) ([]string, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) ListByDealAndCustomer(context.Context, string, string, string, string) ([]*charge.Charge, error) {
	return nil, nil
}
func (r *amendmentChargeRepo) UpdateStatus(context.Context, string, charge.Status, *time.Time, *float64, string) error {
	return nil
}
func (r *amendmentChargeRepo) GetTenantByChargeID(context.Context, string) (string, error) {
	return "", nil
}

type amendmentPayoutRepo struct {
	orders []*payout_order.PayoutOrder
}

func (r *amendmentPayoutRepo) Create(_ context.Context, o *payout_order.PayoutOrder) error {
	r.orders = append(r.orders, o)
	return nil
}
func (r *amendmentPayoutRepo) GetByID(context.Context, string, string) (*payout_order.PayoutOrder, error) {
	return nil, nil
}
func (r *amendmentPayoutRepo) GetBySourceEventID(context.Context, string, string) (*payout_order.PayoutOrder, error) {
	return nil, nil
}
func (r *amendmentPayoutRepo) List(_ context.Context, tenantID string, f payout_order.ListFilter) ([]*payout_order.PayoutOrder, int64, error) {
	var out []*payout_order.PayoutOrder
	for _, o := range r.orders {
		if tenantID != "" && o.TenantID != tenantID {
			continue
		}
		if f.DealID != "" {
			if ref, _ := o.SourceRef["deal_id"].(string); ref != f.DealID {
				continue
			}
		}
		if f.RecipientType != "" && string(o.RecipientType) != f.RecipientType {
			continue
		}
		out = append(out, o)
	}
	return out, int64(len(out)), nil
}
func (r *amendmentPayoutRepo) Totals(context.Context, string, payout_order.ListFilter) (*payout_order.PayoutOrderTotals, error) {
	return nil, nil
}
func (r *amendmentPayoutRepo) ListByIDs(context.Context, string, []string) ([]*payout_order.PayoutOrder, error) {
	return nil, nil
}
func (r *amendmentPayoutRepo) Update(context.Context, *payout_order.PayoutOrder) error { return nil }
func (r *amendmentPayoutRepo) Delete(context.Context, string, string) error              { return nil }

func TestRentalAmendment_CancelsFuturePendingAndInheritsConfigWithoutDuplicates(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC()
	baseMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	prevMonth := baseMonth.AddDate(0, -1, 0)
	start := prevMonth.AddDate(0, 0, 14)      // 15th of previous month
	endOrig := baseMonth.AddDate(0, 3, 0).AddDate(0, 0, -1)  // last day of baseMonth + 2
	endAmend := baseMonth.AddDate(0, 5, 0).AddDate(0, 0, -1) // last day of baseMonth + 4
	signedAt := time.Date(baseMonth.Year(), baseMonth.Month(), 10, 14, 0, 0, 0, time.UTC)

	r, err := rental.New("tenant-1", "deal-1", "contract-1", "prop-1", "cust-1", "owner-1", "broker-1", start, endOrig, 200000)
	require.NoError(t, err)
	rentalRepo := newAmendmentRentalRepo(r)
	rentalSvc := service.NewRentalService(rentalRepo, nil)

	origCfg, err := rental_charge_config.New("tenant-1", "prop-1", "contract-1", "cust-1", "owner-1", start, endOrig, time.Date(prevMonth.Year(), prevMonth.Month(), 20, 0, 0, 0, 0, time.UTC), rental_charge_config.SameMonthProRata, 20, 200000)
	require.NoError(t, err)
	origCfg.AdminFeePercent = 8
	origCfg.BundledItems = []rental_charge_config.BundledItem{
		{Key: "condominio", Description: "Condomínio", AmountCents: 35000, Enabled: true},
	}

	mPrevKey := prevMonth.Format("2006-01")
	mCurrKey := baseMonth.Format("2006-01")
	mPlus1 := baseMonth.AddDate(0, 1, 0)
	mPlus2 := baseMonth.AddDate(0, 2, 0)
	mPlus3 := baseMonth.AddDate(0, 3, 0)
	mPlus4 := baseMonth.AddDate(0, 4, 0)

	// Simulate prevMonth PAID, baseMonth OVERDUE (untouched before day 10 cutoff), +1 and +2 PENDING.
	cPrevPaid, _ := charge.New("contract-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Prev", mPrevKey, 2350, time.Date(prevMonth.Year(), prevMonth.Month(), 20, 0, 0, 0, 0, time.UTC))
	cPrevPaid.Status = charge.StatusPaid
	cCurrOverdue, _ := charge.New("contract-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Curr", mCurrKey, 2350, time.Date(baseMonth.Year(), baseMonth.Month(), 5, 0, 0, 0, 0, time.UTC))
	cCurrOverdue.Status = charge.StatusOverdue
	cPlus1Pending, _ := charge.New("contract-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Plus1", mPlus1.Format("2006-01"), 2350, time.Date(mPlus1.Year(), mPlus1.Month(), 20, 0, 0, 0, 0, time.UTC))
	cPlus2Pending, _ := charge.New("contract-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Plus2", mPlus2.Format("2006-01"), 2350, time.Date(mPlus2.Year(), mPlus2.Month(), 20, 0, 0, 0, 0, time.UTC))

	chargeRepo := &amendmentChargeRepo{charges: []*charge.Charge{cPrevPaid, cCurrOverdue, cPlus1Pending, cPlus2Pending}}
	cfgRepo := newAmendmentConfigRepo(origCfg)
	cfgSvc := service.NewRentalChargeConfigService(cfgRepo, chargeRepo, nil)
	handler := service.NewChargeIssuanceHandler(service.NewChargeService(chargeRepo, nil), cfgSvc, rentalSvc, nil)

	in := service.ContractFinancialsInput{
		EventID:   "evt-amend-1",
		StartDate: start,
		EndDate:   endAmend,
		Payload: &contracts.ContractSignedEventPayload{
			DealID:           "deal-1",
			ContractID:       "amend-1",
			AmendsContractID: "contract-1",
			TenantID:         "tenant-1",
			Type:             "locacao",
			CustomerID:       "cust-1",
			OwnerID:          "owner-1",
			PropertyID:       "prop-1",
			Value:            2500,
			SignedAt:         signedAt.Format(time.RFC3339),
		},
	}
	require.NoError(t, handler.Handle(ctx, in))

	// Consolidated Rental points to amend-1 while indexing contract-1 in PreviousContractIDs.
	updatedRental, err := rentalRepo.GetByContractID(ctx, "tenant-1", "contract-1")
	require.NoError(t, err)
	require.NotNil(t, updatedRental)
	assert.Equal(t, "amend-1", updatedRental.ContractID)
	assert.Equal(t, []string{"contract-1"}, updatedRental.PreviousContractIDs)
	assert.Equal(t, int64(250000), updatedRental.MonthlyValueCents)

	// Inherited settings on amend-1 config.
	amendCfg, err := cfgRepo.GetByContractID(ctx, "tenant-1", "amend-1")
	require.NoError(t, err)
	require.NotNil(t, amendCfg)
	assert.Equal(t, 20, amendCfg.DefaultDueDay)
	assert.Equal(t, float64(8), amendCfg.AdminFeePercent)
	require.Len(t, amendCfg.BundledItems, 1)
	assert.Equal(t, "condominio", amendCfg.BundledItems[0].Key)

	// Verify charges on contract-1: prevMonth PAID, baseMonth OVERDUE, +1/+2 CANCELLED.
	origList, _, _ := chargeRepo.List(ctx, "tenant-1", "contract-1", "", "", 100, 0)
	byMonthOrig := map[string]*charge.Charge{}
	for _, ch := range origList {
		byMonthOrig[ch.ReferenceMonth] = ch
	}
	assert.Equal(t, charge.StatusPaid, byMonthOrig[mPrevKey].Status)
	assert.Equal(t, charge.StatusOverdue, byMonthOrig[mCurrKey].Status)
	assert.Equal(t, charge.StatusCancelled, byMonthOrig[mPlus1.Format("2006-01")].Status)
	assert.Equal(t, charge.StatusCancelled, byMonthOrig[mPlus2.Format("2006-01")].Status)

	// Verify charges on amend-1: ONLY +1..+4 (never prevMonth or baseMonth!).
	amendList, _, _ := chargeRepo.List(ctx, "tenant-1", "amend-1", "", "", 100, 0)
	var months []string
	for _, ch := range amendList {
		months = append(months, ch.ReferenceMonth)
		assert.Equal(t, float64(2850), ch.Amount.Float(), "month %s must reflect 2500 rent + 350 condo", ch.ReferenceMonth)
	}
	assert.Equal(t, []string{
		mPlus1.Format("2006-01"),
		mPlus2.Format("2006-01"),
		mPlus3.Format("2006-01"),
		mPlus4.Format("2006-01"),
	}, months)
}

func TestBrokerCommissionAndPayout_AmendmentWithChangedValueDoesNotDuplicate(t *testing.T) {
	ctx := context.Background()
	txRepo := &mockTxRepo{}
	commRepo := &mockCommissionRepo{}
	payoutRepo := &amendmentPayoutRepo{}
	txSvc := service.NewTransactionService(txRepo)
	commSvc := service.NewCommissionService(commRepo)
	commHandler := service.NewBrokerCommissionHandler(txSvc, commSvc, nil)
	payoutSvc := service.NewPayoutOrchestrationService(payoutRepo, nil, nil)
	payoutSvc.SetCommissionService(commSvc)

	original := newSALEBrokerInput()
	original.EventID = "evt-orig"
	original.Payload.ContractID = "orig-1"
	original.Payload.Value = 500000
	require.NoError(t, commHandler.Handle(ctx, original))
	require.NoError(t, payoutSvc.OnContractSigned(ctx, original))
	initialComms := len(commRepo.created)
	initialPayouts := len(payoutRepo.orders)
	require.NotZero(t, initialComms)
	require.NotZero(t, initialPayouts)

	// Amendment changes Deal Value (hence PlanHash differs!) and uses new ContractID.
	amendment := newSALEBrokerInput()
	amendment.EventID = "evt-amend"
	amendment.Payload.ContractID = "amend-1"
	amendment.Payload.AmendsContractID = "orig-1"
	amendment.Payload.Value = 550000
	require.NoError(t, commHandler.Handle(ctx, amendment))
	require.NoError(t, payoutSvc.OnContractSigned(ctx, amendment))

	assert.Equal(t, initialComms, len(commRepo.created), "amendment with changed value must not duplicate commissions")
	assert.Equal(t, initialPayouts, len(payoutRepo.orders), "amendment with changed value must not duplicate broker payout orders")

	// Even if all prior payout orders for the deal were later cancelled, a subsequent
	// amendment whose commissions were already materialized at the deal level must NOT
	// fail with "commission not found for broker payout".
	for _, o := range payoutRepo.orders {
		o.Status = payout_order.StatusCancelled
	}
	amendment2 := newSALEBrokerInput()
	amendment2.EventID = "evt-amend-2"
	amendment2.Payload.ContractID = "amend-2"
	amendment2.Payload.AmendsContractID = "amend-1"
	amendment2.Payload.Value = 575000
	require.NoError(t, commHandler.Handle(ctx, amendment2))
	require.NoError(t, payoutSvc.OnContractSigned(ctx, amendment2))
	assert.Equal(t, initialComms, len(commRepo.created))
	assert.Equal(t, initialPayouts, len(payoutRepo.orders))
}

func TestCrossCompanyHandler_SkipsAmendment(t *testing.T) {
	txRepo := &crossCompanyTxRepo{}
	royaltyRepo := &mockPartnerRoyaltyRepo{}
	cross := &fakeCrossRepo{
		ownerTenant: "owner-tenant",
		partnership: &repository.PartnershipFinancials{
			ID:                "pf-1",
			Type:              "franchise",
			Status:            "active",
			RequesterTenant:   "owner-tenant",
			TargetTenant:      "tenant-1",
			OwnerCompanyPct:   50,
			ClosingCompanyPct: 50,
			RoyaltyPercentage: 10,
		},
	}
	h := service.NewCrossCompanyHandler(cross, service.NewTransactionService(txRepo), nil, service.NewPartnerRoyaltyService(royaltyRepo))
	in := service.ContractFinancialsInput{
		EventID: "evt-amend-cc",
		Payload: &contracts.ContractSignedEventPayload{
			DealID:           "deal-1",
			ContractID:       "amend-1",
			AmendsContractID: "orig-1",
			TenantID:         "tenant-1",
			Value:            400000,
			CommissionPct:    6,
		},
		CrossCompany: &service.CrossCompanySettlement{},
	}
	require.NoError(t, h.Handle(context.Background(), in))
	assert.Zero(t, txRepo.createCalls)
	assert.Zero(t, royaltyRepo.createCalls)
}

func TestContractTerminatedHandler_CancelsChargesAcrossPreviousContractIDs(t *testing.T) {
	ctx := context.Background()
	start := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	r, err := rental.New("tenant-1", "deal-1", "orig-1", "prop-1", "cust-1", "owner-1", "", start, end, 200000)
	require.NoError(t, err)
	r.ApplyAmendment("amend-1", start, end, 250000)
	rentalRepo := newAmendmentRentalRepo(r)

	chOrigFuture, _ := charge.New("orig-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Orig Future", "2026-08", 2000, time.Date(2026, 8, 10, 0, 0, 0, 0, time.UTC))
	chAmendPastPaid, _ := charge.New("amend-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Amend Paid", "2026-05", 2500, time.Date(2026, 5, 10, 0, 0, 0, 0, time.UTC))
	chAmendPastPaid.Status = charge.StatusPaid
	chAmendFuture, _ := charge.New("amend-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Amend Future", "2026-09", 2500, time.Date(2026, 9, 10, 0, 0, 0, 0, time.UTC))
	chargeRepo := &amendmentChargeRepo{charges: []*charge.Charge{chOrigFuture, chAmendPastPaid, chAmendFuture}}

	termHandler := service.NewContractTerminatedEventHandler(nil, chargeRepo, nil, nil, rentalRepo)
	evt := struct{ contracts.ContractTerminatedEvent }{
		ContractTerminatedEvent: contracts.ContractTerminatedEvent{
			EventIDVal: "evt-term-1",
			Data: contracts.ContractTerminatedEventPayload{
				TenantID:        "tenant-1",
				ContractID:      "amend-1",
				DealID:          "deal-1",
				PropertyID:      "prop-1",
				OwnerID:         "owner-1",
				CustomerID:      "cust-1",
				TerminationDate: "2026-07-01T00:00:00Z",
				Reason:          "entrega das chaves",
			},
		},
	}
	require.NoError(t, termHandler(ctx, evt.ContractTerminatedEvent))

	storedRental, _ := rentalRepo.GetByContractID(ctx, "tenant-1", "orig-1")
	assert.Equal(t, rental.StatusRescinded, storedRental.Status)

	gotOrig, _ := chargeRepo.GetByID(ctx, "tenant-1", chOrigFuture.ID)
	gotPaid, _ := chargeRepo.GetByID(ctx, "tenant-1", chAmendPastPaid.ID)
	gotAmend, _ := chargeRepo.GetByID(ctx, "tenant-1", chAmendFuture.ID)
	assert.Equal(t, charge.StatusCancelled, gotOrig.Status, "future pending charge on previous contract must also be cancelled")
	assert.Equal(t, charge.StatusPaid, gotPaid.Status)
	assert.Equal(t, charge.StatusCancelled, gotAmend.Status)
}

type amendmentSalePlanRepo struct {
	plans map[string]*sale_billing_plan.SaleBillingPlan
}

func (r *amendmentSalePlanRepo) Create(_ context.Context, plan *sale_billing_plan.SaleBillingPlan) (*sale_billing_plan.SaleBillingPlan, error) {
	if r.plans == nil {
		r.plans = map[string]*sale_billing_plan.SaleBillingPlan{}
	}
	r.plans[plan.ContractID] = plan
	return plan, nil
}
func (r *amendmentSalePlanRepo) GetByID(_ context.Context, _ string, id string) (*sale_billing_plan.SaleBillingPlan, error) {
	for _, p := range r.plans {
		if p.ID == id {
			return p, nil
		}
	}
	return nil, nil
}
func (r *amendmentSalePlanRepo) GetByContractID(_ context.Context, _ string, contractID string) (*sale_billing_plan.SaleBillingPlan, error) {
	return r.plans[contractID], nil
}
func (r *amendmentSalePlanRepo) Update(_ context.Context, plan *sale_billing_plan.SaleBillingPlan) error {
	r.plans[plan.ContractID] = plan
	return nil
}
func (r *amendmentSalePlanRepo) Delete(context.Context, string, string) error { return nil }

type amendmentSaleDraftRepo struct {
	draft *sale_billing_plan_draft.Draft
}

func (r *amendmentSaleDraftRepo) Upsert(_ context.Context, d *sale_billing_plan_draft.Draft) error {
	r.draft = d
	return nil
}
func (r *amendmentSaleDraftRepo) GetActiveByDeal(_ context.Context, _ string, dealID string) (*sale_billing_plan_draft.Draft, error) {
	if r.draft != nil && r.draft.DealID == dealID && r.draft.ConsumedAt == nil {
		return r.draft, nil
	}
	return nil, nil
}
func (r *amendmentSaleDraftRepo) GetActiveByDealForService(ctx context.Context, tenantID, dealID string) (*sale_billing_plan_draft.Draft, error) {
	return r.GetActiveByDeal(ctx, tenantID, dealID)
}
func (r *amendmentSaleDraftRepo) MarkConsumed(_ context.Context, _ string, dealID string) error {
	if r.draft != nil && r.draft.DealID == dealID {
		now := time.Now().UTC()
		r.draft.ConsumedAt = &now
	}
	return nil
}

func TestSaleAmendment_CancelsPriorPendingOnlyWhenRevisedPlanMaterializes(t *testing.T) {
	ctx := context.Background()
	chargeRepo := &amendmentChargeRepo{}
	planRepo := &amendmentSalePlanRepo{}
	draftRepo := &amendmentSaleDraftRepo{}
	chargeSvc := service.NewChargeService(chargeRepo, nil)
	salePlanSvc := service.NewSaleBillingPlanService(planRepo, chargeSvc).WithDraftRepo(draftRepo)
	handler := service.NewChargeIssuanceHandler(chargeSvc, nil, nil, salePlanSvc)

	// 1. Original SALE with down payment + 2 installments via draft.
	origDue := time.Now().UTC().AddDate(0, 0, 10)
	origDraft, err := sale_billing_plan_draft.New(
		"tenant-1", "deal-sale-1", sale_billing_plan.ModeInstallments,
		30000000, 10000000, 10000000, 2, origDue, 30,
		sale_billing_plan.CompositeInput{}, "op-1",
	)
	require.NoError(t, err)
	draftRepo.draft = origDraft

	require.NoError(t, handler.Handle(ctx, service.ContractFinancialsInput{
		EventID: "evt-sale-orig",
		Payload: &contracts.ContractSignedEventPayload{
			DealID:     "deal-sale-1",
			ContractID: "orig-sale-1",
			TenantID:   "tenant-1",
			Type:       "venda",
			CustomerID: "cust-1",
			OwnerID:    "owner-1",
			PropertyID: "prop-1",
			Value:      300000,
		},
	}))

	// Mark downpayment PAID, leave installments PENDING.
	origCharges, _, _ := chargeRepo.List(ctx, "tenant-1", "orig-sale-1", "", "", 10, 0)
	require.Len(t, origCharges, 3)
	for _, ch := range origCharges {
		assert.Equal(t, "deal-sale-1", ch.DealID)
		if ch.Description == "Sinal / Entrada" {
			ch.Status = charge.StatusPaid
			require.NoError(t, chargeRepo.Update(ctx, ch))
		}
	}

	// 2. Non-financial amendment without new draft: keeps orig-sale-1 installment PENDING.
	require.NoError(t, handler.Handle(ctx, service.ContractFinancialsInput{
		EventID: "evt-sale-amend-1",
		Payload: &contracts.ContractSignedEventPayload{
			DealID:           "deal-sale-1",
			ContractID:       "amend-sale-1",
			AmendsContractID: "orig-sale-1",
			TenantID:         "tenant-1",
			Type:             "venda",
			CustomerID:       "cust-1",
			OwnerID:          "owner-1",
			PropertyID:       "prop-1",
			Value:            300000,
		},
	}))
	origChargesAfterNonFinancial, _, _ := chargeRepo.List(ctx, "tenant-1", "orig-sale-1", "", "", 10, 0)
	for _, ch := range origChargesAfterNonFinancial {
		if ch.Description != "Sinal / Entrada" {
			assert.Equal(t, charge.StatusPending, ch.Status)
		}
	}

	// 3. Financial amendment WITH a revised draft: cancels untouched PENDING from orig-sale-1, preserves PAID, creates amend-sale-2 charges.
	revDraft, err := sale_billing_plan_draft.New(
		"tenant-1", "deal-sale-1", sale_billing_plan.ModeSingle,
		28000000, 0, 28000000, 1, origDue.AddDate(0, 1, 0), 30,
		sale_billing_plan.CompositeInput{}, "op-1",
	)
	require.NoError(t, err)
	draftRepo.draft = revDraft

	require.NoError(t, handler.Handle(ctx, service.ContractFinancialsInput{
		EventID: "evt-sale-amend-2",
		Payload: &contracts.ContractSignedEventPayload{
			DealID:           "deal-sale-1",
			ContractID:       "amend-sale-2",
			AmendsContractID: "amend-sale-1",
			TenantID:         "tenant-1",
			Type:             "venda",
			CustomerID:       "cust-1",
			OwnerID:          "owner-1",
			PropertyID:       "prop-1",
			Value:            280000,
		},
	}))

	origChargesFinal, _, _ := chargeRepo.List(ctx, "tenant-1", "orig-sale-1", "", "", 10, 0)
	for _, ch := range origChargesFinal {
		if ch.Description == "Sinal / Entrada" {
			assert.Equal(t, charge.StatusPaid, ch.Status)
		} else {
			assert.Equal(t, charge.StatusCancelled, ch.Status, "untouched pending charge from prior contract must cancel when revised SALE plan materializes")
		}
	}
	amend2Charges, _, _ := chargeRepo.List(ctx, "tenant-1", "amend-sale-2", "", "", 10, 0)
	require.Len(t, amend2Charges, 1)
	assert.Equal(t, float64(280000), amend2Charges[0].Amount.Float())
	assert.Equal(t, "deal-sale-1", amend2Charges[0].DealID)
}

type readjustedEventStub struct {
	id      string
	payload contracts.ContractReadjustedEventPayload
}

func (e readjustedEventStub) EventID() string      { return e.id }
func (e readjustedEventStub) Name() string         { return "contract.readjusted" }
func (e readjustedEventStub) Payload() interface{} { return e.payload }

func TestContractReadjustedEventHandler_UpdatesRentalMonthlyValueAndSameDayCharge(t *testing.T) {
	ctx := context.Background()
	nowUTC := time.Now().UTC()
	dueDay := nowUTC.Day()
	if dueDay > 28 {
		dueDay = 28
	}
	effDateUTC := time.Date(nowUTC.Year(), nowUTC.Month(), dueDay, 0, 0, 0, 0, time.UTC)
	start := effDateUTC.AddDate(0, -2, 0)
	end := effDateUTC.AddDate(1, 0, 0)
	firstCharge := effDateUTC.AddDate(0, -1, 0)

	r, err := rental.New("tenant-1", "deal-1", "ct-rental-1", "prop-1", "ten-1", "own-1", "brk-1", start, end, 250000)
	require.NoError(t, err)
	rentalRepo := newAmendmentRentalRepo(r)

	cfg, err := rental_charge_config.New(
		"tenant-1", "prop-1", "ct-rental-1", "ten-1", "own-1",
		start, end, firstCharge, rental_charge_config.SameMonthProRata, dueDay, 250000,
	)
	require.NoError(t, err)
	configRepo := &amendmentConfigRepo{byContract: map[string]*rental_charge_config.RentalChargeConfig{cfg.ContractID: cfg}}

	dueCharge, err := charge.New(cfg.ContractID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, cfg.TenantID, charge.TypeRent, "Aluguel + Encargos", effDateUTC.Format("2006-01"), 2500, effDateUTC)
	require.NoError(t, err)
	dueCharge.LineItems = []charge.LineItem{{Description: "Aluguel", AmountCents: 250000, SourceType: "rental_base", SourceID: cfg.ID}}
	dueCharge.SourceEventID = "rental." + cfg.ID + ".month." + effDateUTC.Format("2006-01") + ".r0"
	chargeRepo := &amendmentChargeRepo{charges: []*charge.Charge{dueCharge}}

	rccSvc := service.NewRentalChargeConfigService(configRepo, chargeRepo, nil)
	handler := service.NewContractReadjustedEventHandler(rccSvc, rentalRepo)

	// Send BRT midnight (03:00Z) on effDateUTC to exercise civil-date normalization too.
	effBRT := effDateUTC.Add(3 * time.Hour)
	err = handler(ctx, readjustedEventStub{
		id: "evt-readjust-1",
		payload: contracts.ContractReadjustedEventPayload{
			TenantID:      "tenant-1",
			ContractID:    "ct-rental-1",
			DealID:        "deal-1",
			PreviousValue: 2500,
			NewValue:      2750,
			EffectiveFrom: effBRT.Format(time.RFC3339),
			Timestamp:     time.Now().UTC().Format(time.RFC3339),
		},
	})
	require.NoError(t, err)

	updatedRental, err := rentalRepo.GetByContractID(ctx, "tenant-1", "ct-rental-1")
	require.NoError(t, err)
	require.NotNil(t, updatedRental)
	assert.Equal(t, int64(275000), updatedRental.MonthlyValueCents)
	assert.Equal(t, int64(275000), chargeRepo.charges[0].TotalAmount.Cents())
}

func TestRentalAmendment_NextMonthAccumulatedInheritsDueDayWithoutStaleFirstChargeDate(t *testing.T) {
	ctx := context.Background()
	now := time.Now().UTC()
	baseMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	prevMonth := baseMonth.AddDate(0, -1, 0)
	start := prevMonth.AddDate(0, 0, 1) // day 2
	endOrig := baseMonth.AddDate(0, 3, 0).AddDate(0, 0, -1)
	endAmend := baseMonth.AddDate(0, 5, 0).AddDate(0, 0, -1)
	signedAt := time.Date(baseMonth.Year(), baseMonth.Month(), 5, 14, 0, 0, 0, time.UTC)

	r, err := rental.New("tenant-1", "deal-1", "orig-nm-1", "prop-1", "cust-1", "owner-1", "broker-1", start, endOrig, 200000)
	require.NoError(t, err)
	rentalRepo := newAmendmentRentalRepo(r)
	rentalSvc := service.NewRentalService(rentalRepo, nil)

	origCfg, err := rental_charge_config.New(
		"tenant-1", "prop-1", "orig-nm-1", "cust-1", "owner-1",
		start, endOrig, time.Date(baseMonth.Year(), baseMonth.Month(), 20, 0, 0, 0, 0, time.UTC),
		rental_charge_config.NextMonthAccumulated, 20, 200000,
	)
	require.NoError(t, err)

	mCurrKey := baseMonth.Format("2006-01")
	mPlus1 := baseMonth.AddDate(0, 1, 0)
	cCurrPaid, _ := charge.New("orig-nm-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Curr", mCurrKey, 2000, time.Date(baseMonth.Year(), baseMonth.Month(), 20, 0, 0, 0, 0, time.UTC))
	cCurrPaid.Status = charge.StatusPaid
	cPlus1Pending, _ := charge.New("orig-nm-1", "cust-1", "owner-1", "prop-1", "tenant-1", charge.TypeRent, "Plus1", mPlus1.Format("2006-01"), 2000, time.Date(mPlus1.Year(), mPlus1.Month(), 20, 0, 0, 0, 0, time.UTC))

	chargeRepo := &amendmentChargeRepo{charges: []*charge.Charge{cCurrPaid, cPlus1Pending}}
	cfgRepo := newAmendmentConfigRepo(origCfg)
	cfgSvc := service.NewRentalChargeConfigService(cfgRepo, chargeRepo, nil)
	handler := service.NewChargeIssuanceHandler(service.NewChargeService(chargeRepo, nil), cfgSvc, rentalSvc, nil)

	in := service.ContractFinancialsInput{
		EventID:   "evt-amend-nm-1",
		StartDate: start,
		EndDate:   endAmend,
		Payload: &contracts.ContractSignedEventPayload{
			DealID:           "deal-1",
			ContractID:       "amend-nm-1",
			AmendsContractID: "orig-nm-1",
			TenantID:         "tenant-1",
			Type:             "locacao",
			CustomerID:       "cust-1",
			OwnerID:          "owner-1",
			PropertyID:       "prop-1",
			Value:            2500,
			SignedAt:         signedAt.Format(time.RFC3339),
		},
	}
	require.NoError(t, handler.Handle(ctx, in))

	amendCfg, err := cfgRepo.GetByContractID(ctx, "tenant-1", "amend-nm-1")
	require.NoError(t, err)
	require.NotNil(t, amendCfg)
	assert.Equal(t, 20, amendCfg.DefaultDueDay)
	assert.Equal(t, 20, amendCfg.FirstChargeDate.Day(), "firstChargeDate herdado deve usar o dia de vencimento padrão (20), não o dia da assinatura")

	amendList, _, _ := chargeRepo.List(ctx, "tenant-1", "amend-nm-1", "", "", 100, 0)
	for _, ch := range amendList {
		assert.NotEqual(t, mCurrKey, ch.ReferenceMonth, "mês já coberto pelo contrato anterior não pode ser reemitido em NextMonthAccumulated")
	}
}
