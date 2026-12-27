package services

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/utility_account"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestBuildBundledLineItemsSetsEconomicOwnership garante que a dimensão de
// titularidade econômica (seção 9.4 do compêndio) seja preenchida nos itens
// gerados: aluguel/condomínio/IPTU liquidam para o dono do imóvel, enquanto a
// taxa de administração pertence à imobiliária (TenantID).
func TestBuildBundledLineItemsSetsEconomicOwnership(t *testing.T) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:            "cfg-1",
		TenantID:      "imobiliaria-1",
		OwnerID:       "owner-1",
		MonthlyAmount: 500000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 70000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 30000, Enabled: true},
			{Key: "admin_fee", Description: "Taxa de administração", AmountCents: 40000, Enabled: true},
			{Key: "seguro_fianca", Description: "Seguro fiança", AmountCents: 10000, Enabled: false},
		},
	}

	monthlyTotal := cfg.TotalMonthlyCents()
	items := buildBundledLineItems(cfg, monthlyTotal, monthlyTotal, 0)
	if len(items) != 4 {
		t.Fatalf("items = %d, want 4 (base + 3 enabled)", len(items))
	}

	byDesc := make(map[string]charge.LineItem, len(items))
	for _, it := range items {
		byDesc[it.Description] = it
		if it.RuleVersionID == "" {
			t.Errorf("item %q lacks rule_version_id", it.Description)
		}
	}

	base := byDesc["Aluguel"]
	if base.EconomicOwnerID != "owner-1" || base.SettlementMode != charge.SettlementModeCollection {
		t.Errorf("base = owner %q mode %q, want owner-1/arrecadacao", base.EconomicOwnerID, base.SettlementMode)
	}

	cond := byDesc["Condomínio"]
	if cond.EconomicOwnerID != "owner-1" || cond.SettlementMode != charge.SettlementModeDirectLiquidation {
		t.Errorf("condominio = owner %q mode %q, want owner-1/liquidacao_direta", cond.EconomicOwnerID, cond.SettlementMode)
	}

	iptu := byDesc["IPTU"]
	if iptu.EconomicOwnerID != "owner-1" || iptu.SettlementMode != charge.SettlementModeDirectLiquidation {
		t.Errorf("iptu = owner %q mode %q, want owner-1/liquidacao_direta", iptu.EconomicOwnerID, iptu.SettlementMode)
	}

	admin := byDesc["Taxa de administração"]
	if admin.EconomicOwnerID != "imobiliaria-1" || admin.SettlementMode != charge.SettlementModeCollection {
		t.Errorf("admin_fee = owner %q mode %q, want imobiliaria-1/arrecadacao", admin.EconomicOwnerID, admin.SettlementMode)
	}

	if _, ok := byDesc["Seguro fiança"]; ok {
		t.Errorf("disabled bundled item should not be emitted")
	}
}

func TestBuildBundledLineItemsEmitsEconomicBaseWithoutExtras(t *testing.T) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:                     "cfg-base",
		TenantID:               "imobiliaria-1",
		OwnerID:                "owner-1",
		MonthlyAmount:          500000,
		MonthlyProductRevision: 3,
	}
	items := buildBundledLineItems(cfg, 500000, 500000, 0)
	if len(items) != 1 {
		t.Fatalf("items = %d, want the typed rental base", len(items))
	}
	base := items[0]
	if base.SourceType != "rental_base" || base.SourceID != cfg.ID || base.AmountCents != 500000 ||
		base.EconomicOwnerID != cfg.OwnerID || base.SettlementMode != charge.SettlementModeCollection || base.RuleVersionID == "" {
		t.Fatalf("unexpected base item: %+v", base)
	}
	if got := rentalChargeRuleVersionID(cfg); got != base.RuleVersionID {
		t.Fatalf("rule version = %q, want %q", base.RuleVersionID, got)
	}
}

func TestBuildBundledLineItemsSplitsAdminFeeToImobiliaria(t *testing.T) {
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:                     "cfg-admin",
		TenantID:               "imobiliaria-1",
		OwnerID:                "owner-1",
		MonthlyAmount:          500000, // R$ 5.000
		MonthlyProductRevision: 1,
		AdminFeePercent:        8, // 8%
	}
	// Sem extras: aluguel = R$5.000; admin = R$400 (imobiliária); owner = R$4.600.
	items := buildBundledLineItems(cfg, 500000, 500000, 8)
	if len(items) != 2 {
		t.Fatalf("items = %d, want [Aluguel, Taxa de administração]", len(items))
	}
	var ownerRent, admin int64
	var adminAllocationType charge.AllocationType
	for _, it := range items {
		switch it.Description {
		case "Aluguel":
			ownerRent = it.AmountCents
		case "Taxa de administração":
			admin = it.AmountCents
			adminAllocationType = it.AllocationType
		}
	}
	if ownerRent != 460000 || admin != 40000 {
		t.Fatalf("owner=%d admin=%d, want 460000/40000", ownerRent, admin)
	}
	if ownerRent+admin != 500000 {
		t.Fatalf("split does not preserve charge total: %d+%d != 500000", ownerRent, admin)
	}
	if adminAllocationType != charge.AllocationTypeRevenue {
		t.Fatalf("admin allocation_type = %q, want revenue (receita da imobiliária)", adminAllocationType)
	}

	// Com condomínio/IPTU: o admin escala pro-rata e não muda o total.
	cfg2 := &rental_charge_config.RentalChargeConfig{
		ID: "cfg2", TenantID: "imobiliaria-1", OwnerID: "owner-1",
		MonthlyAmount: 500000, MonthlyProductRevision: 1, AdminFeePercent: 8,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 70000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 30000, Enabled: true},
		},
	}
	items2 := buildBundledLineItems(cfg2, 600000, 600000, 8)
	var total int64
	for _, it := range items2 {
		total += it.AmountCents
	}
	if total != 600000 {
		t.Fatalf("total = %d, want 600000 (total da cobrança inalterado)", total)
	}
}

func TestValidateLineItemsRejectsUnknownSettlementMode(t *testing.T) {
	err := charge.ValidateLineItems([]charge.LineItem{
		{Description: "Aluguel", AmountCents: 100, SettlementMode: charge.SettlementMode("foo")},
	}, 100)
	if err == nil {
		t.Fatal("expected error for unknown settlement_mode")
	}
}

type bundledTestConfigRepo struct {
	cfg *rental_charge_config.RentalChargeConfig
}

func (r *bundledTestConfigRepo) Create(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	r.cfg = cfg
	return nil
}
func (r *bundledTestConfigRepo) GetByID(_ context.Context, _, id string) (*rental_charge_config.RentalChargeConfig, error) {
	if r.cfg != nil && r.cfg.ID == id {
		return r.cfg, nil
	}
	return nil, nil
}
func (r *bundledTestConfigRepo) GetByContractID(_ context.Context, _, contractID string) (*rental_charge_config.RentalChargeConfig, error) {
	if r.cfg != nil && r.cfg.ContractID == contractID {
		return r.cfg, nil
	}
	return nil, nil
}
func (r *bundledTestConfigRepo) Update(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	r.cfg = cfg
	return nil
}
func (r *bundledTestConfigRepo) Delete(_ context.Context, _, _ string) error { return nil }

type bundledTestChargeRepo struct {
	charges []*charge.Charge
}

func (r *bundledTestChargeRepo) Create(_ context.Context, c *charge.Charge) error {
	r.charges = append(r.charges, c)
	return nil
}
func (r *bundledTestChargeRepo) Update(_ context.Context, c *charge.Charge) error {
	for i := range r.charges {
		if r.charges[i].ID == c.ID {
			r.charges[i] = c
			return nil
		}
	}
	return nil
}
func (r *bundledTestChargeRepo) List(_ context.Context, _, contractID, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	var out []*charge.Charge
	for _, c := range r.charges {
		if c.ContractID == contractID {
			out = append(out, c)
		}
	}
	return out, int64(len(out)), nil
}

type bundledTestUtilityRepo struct {
	accounts []*utility_account.UtilityAccount
}

func (r *bundledTestUtilityRepo) Create(_ context.Context, a *utility_account.UtilityAccount) error {
	r.accounts = append(r.accounts, a)
	return nil
}
func (r *bundledTestUtilityRepo) GetByID(_ context.Context, _, id string) (*utility_account.UtilityAccount, error) {
	for _, a := range r.accounts {
		if a.ID == id {
			return a, nil
		}
	}
	return nil, nil
}
func (r *bundledTestUtilityRepo) ListByContract(_ context.Context, _, contractID string) ([]*utility_account.UtilityAccount, error) {
	var out []*utility_account.UtilityAccount
	for _, a := range r.accounts {
		if a.ContractID == contractID {
			out = append(out, a)
		}
	}
	return out, nil
}
func (r *bundledTestUtilityRepo) Update(_ context.Context, a *utility_account.UtilityAccount) error {
	for i := range r.accounts {
		if r.accounts[i].ID == a.ID {
			r.accounts[i] = a
			return nil
		}
	}
	return nil
}
func (r *bundledTestUtilityRepo) Delete(_ context.Context, _, id string) error {
	filtered := r.accounts[:0]
	for _, a := range r.accounts {
		if a.ID != id {
			filtered = append(filtered, a)
		}
	}
	r.accounts = filtered
	return nil
}

func TestBuildChargesMixedProRataAndUtilityAccountRouting(t *testing.T) {
	loc := time.UTC
	start := time.Date(2026, 12, 13, 0, 0, 0, 0, loc)
	end := time.Date(2027, 2, 10, 0, 0, 0, 0, loc)
	firstDue := time.Date(2027, 1, 9, 0, 0, 0, 0, loc)

	cfg := &rental_charge_config.RentalChargeConfig{
		ID:              "cfg-mixed",
		TenantID:        "tenant-1",
		PropertyID:      "prop-1",
		ContractID:      "contract-1",
		TenantPartyID:   "tenant-party-1",
		OwnerID:         "owner-1",
		StartDate:       start,
		EndDate:         end,
		FirstChargeDate: firstDue,
		FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy:   rental_charge_config.ProRataPolicyActualActual,
		DefaultDueDay:   10,
		MonthlyAmount:   320000, // R$ 3.200
		AdminFeePercent: 10,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 30000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 10000, Enabled: true},
			{Key: "seguro_fianca", Description: "Seguro Fiança", AmountCents: 8000, Enabled: true},
			{Key: "seguro_incendio", Description: "Seguro Incêndio", AmountCents: 4500, Enabled: true},
		},
	}
	utilityRepo := &bundledTestUtilityRepo{
		accounts: []*utility_account.UtilityAccount{
			{ID: "u-condo", TenantID: "tenant-1", ContractID: "contract-1", BillingMode: utility_account.BillingModeBundled, BundledItemKey: "condominio", ResponsibleParty: utility_account.ResponsibleTenant, Provider: "Condo", Status: utility_account.StatusActive},
			{ID: "u-iptu", TenantID: "tenant-1", ContractID: "contract-1", BillingMode: utility_account.BillingModeBundled, BundledItemKey: "iptu", ResponsibleParty: utility_account.ResponsibleOwner, Provider: "Pref Muni", Status: utility_account.StatusActive},
			{ID: "u-seguro", TenantID: "tenant-1", ContractID: "contract-1", BillingMode: utility_account.BillingModeBundled, BundledItemKey: "seguro_fianca", ResponsibleParty: utility_account.ResponsibleTenant, Provider: "Seguradora", Status: utility_account.StatusActive},
			// seguro_incendio intentionally has NO linked UtilityAccount (must route to Collection / repasse)
		},
	}
	svc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, &bundledTestChargeRepo{}, nil)
	svc.SetUtilityAccounts(utilityRepo)

	charges, err := svc.buildCharges(context.Background(), cfg)
	require.NoError(t, err)
	require.Len(t, charges, 3) // 12/2026 (first), 01/2027 (full), 02/2027 (last residual)

	// 1) First charge (12/2026): 19/31 days -> rent=196129, condo=18387, iptu=6129; insurances FULL (8000, 4500)
	firstByID := map[string]charge.LineItem{}
	for _, it := range charges[0].LineItems {
		firstByID[it.SourceID] = it
	}
	assert.Equal(t, int64(18387), firstByID["condominio"].AmountCents)
	assert.Equal(t, int64(6129), firstByID["iptu"].AmountCents)
	assert.Equal(t, int64(8000), firstByID["seguro_fianca"].AmountCents)
	assert.Equal(t, int64(4500), firstByID["seguro_incendio"].AmountCents)
	// Settlement modes follow A3: Tenant->DirectLiquidation+CreditorName, Owner/none->Collection
	assert.Equal(t, charge.SettlementModeDirectLiquidation, firstByID["condominio"].SettlementMode)
	assert.Equal(t, "Condo", firstByID["condominio"].CreditorName)
	assert.Empty(t, firstByID["condominio"].AllocationType)
	assert.Equal(t, charge.SettlementModeCollection, firstByID["iptu"].SettlementMode)
	assert.Equal(t, charge.SettlementModeDirectLiquidation, firstByID["seguro_fianca"].SettlementMode)
	assert.Equal(t, charge.AllocationTypeInsurerPayable, firstByID["seguro_fianca"].AllocationType)
	assert.Equal(t, "Seguradora", firstByID["seguro_fianca"].CreditorName)
	assert.Equal(t, charge.SettlementModeCollection, firstByID["seguro_incendio"].SettlementMode)
	// Admin fee applies ONLY on base rent (10% of 196129 = 19613)
	assert.Equal(t, int64(19613), firstByID["admin_fee"].AmountCents)

	// 2) Last residual charge (02/2027, 10/28 days): condo & iptu prorated, insurances STILL full per A1
	lastByID := map[string]charge.LineItem{}
	for _, it := range charges[2].LineItems {
		lastByID[it.SourceID] = it
	}
	assert.Equal(t, int64(10714), lastByID["condominio"].AmountCents)
	assert.Equal(t, int64(3571), lastByID["iptu"].AmountCents)
	assert.Equal(t, int64(8000), lastByID["seguro_fianca"].AmountCents)
	assert.Equal(t, int64(4500), lastByID["seguro_incendio"].AmountCents)

	// 3) Accumulated first charge (A2): non-prorated insurance still charges 1x full amount
	cfgAcc := *cfg
	cfgAcc.FirstChargeType = rental_charge_config.NextMonthAccumulated
	accCharges, err := svc.buildCharges(context.Background(), &cfgAcc)
	require.NoError(t, err)
	accFirstByID := map[string]charge.LineItem{}
	for _, it := range accCharges[0].LineItems {
		accFirstByID[it.SourceID] = it
	}
	// Condo accumulated = 18387 (Dec pro-rata) + 30000 (Jan full) = 48387
	assert.Equal(t, int64(48387), accFirstByID["condominio"].AmountCents)
	// Seguro fiança accumulated = 1x 8000 per A2
	assert.Equal(t, int64(8000), accFirstByID["seguro_fianca"].AmountCents)
}

func TestSyncBundledBillsReclassifiesPaidChargesAndCreatesMissingInsuranceBill(t *testing.T) {
	ctx := context.Background()
	tenantID, ownerID, propID, contractID, payerID := "tenant-1", "owner-1", "prop-1", "contract-1", "payer-1"
	start := time.Date(2026, 12, 13, 0, 0, 0, 0, time.UTC)
	end := time.Date(2029, 6, 12, 0, 0, 0, 0, time.UTC)
	due := time.Date(2027, 1, 9, 0, 0, 0, 0, time.UTC)

	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-1", TenantID: tenantID, PropertyID: propID, ContractID: contractID,
		TenantPartyID: payerID, OwnerID: ownerID, StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 320000, AdminFeePercent: 10,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 30000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 10000, Enabled: true},
			{Key: "seguro_fianca", Description: "Seguro Fiança", AmountCents: 8000, Enabled: true},
		},
	}

	// Build historical paid charge for 12/2026 where seguro_fianca was wrongly Collection (4903 cents)
	cPaid, err := charge.NewWithLineItems(contractID, payerID, ownerID, propID, tenantID,
		charge.TypeRent, "Aluguel + Encargos", "2026-12", 2255.48, due, []charge.LineItem{
			{Description: "Aluguel", AmountCents: 176516, SourceType: "rental_base", SourceID: cfg.ID, EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Taxa de administração", AmountCents: 19613, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: tenantID, SettlementMode: charge.SettlementModeCollection, AllocationType: charge.AllocationTypeRevenue, RuleVersionID: "r1"},
			{Description: "Condomínio", AmountCents: 18387, SourceType: "rental_bundled_item", SourceID: "condominio", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
			{Description: "IPTU", AmountCents: 6129, SourceType: "rental_bundled_item", SourceID: "iptu", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
			{Description: "Seguro Fiança", AmountCents: 4903, SourceType: "rental_bundled_item", SourceID: "seguro_fianca", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
		})
	require.NoError(t, err)
	method, allocations, err := NewEconomicAllocationService(nil).BuildPaymentAllocations(ctx, cPaid, "pay-1", 225548)
	require.NoError(t, err)
	_, err = cPaid.ApplyPaymentWithAllocations("pay-1", 2255.48, "PIX", time.Now(), method, allocations)
	require.NoError(t, err)

	// Open future PENDING charge (2027-02) with stale settlement + prorated amount check
	cPending, err := charge.NewWithLineItems(contractID, payerID, ownerID, propID, tenantID,
		charge.TypeRent, "Aluguel + Encargos", "2027-02", 3680.00, time.Date(2027, 2, 10, 0, 0, 0, 0, time.UTC), []charge.LineItem{
			{Description: "Aluguel", AmountCents: 288000, SourceType: "rental_base", SourceID: cfg.ID, EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Taxa de administração", AmountCents: 32000, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: tenantID, SettlementMode: charge.SettlementModeCollection, AllocationType: charge.AllocationTypeRevenue, RuleVersionID: "r1"},
			{Description: "Condomínio", AmountCents: 30000, SourceType: "rental_bundled_item", SourceID: "condominio", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
			{Description: "IPTU", AmountCents: 10000, SourceType: "rental_bundled_item", SourceID: "iptu", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
			{Description: "Seguro Fiança", AmountCents: 8000, SourceType: "rental_bundled_item", SourceID: "seguro_fianca", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
		})
	require.NoError(t, err)

	transferRepo := &chargeIdentityTransferRepo{}
	billRepo := newFakeManagedBillRepo()
	transferSvc := NewTransferService(transferRepo)
	billSvc := NewManagedBillService(billRepo, transferRepo)
	hook := NewTransferChargeHook(transferSvc, nil).WithManagedBillService(billSvc)
	// Initial payment created transfer with Reserved=24516 (condo+iptu) and 2 APPROVED bills with Creditor="Condomínio"/"IPTU"
	require.NoError(t, hook.EnsureMonthlyForChargePaid(ctx, cPaid))
	for _, b := range billRepo.byID {
		_, approveErr := billSvc.Approve(ctx, tenantID, b.ID, "approver-1", b.Version)
		require.NoError(t, approveErr)
	}
	assert.Equal(t, 2, len(billRepo.byID))
	trBefore, err := transferRepo.GetBySourceChargeID(ctx, tenantID, cPaid.ID)
	require.NoError(t, err)
	require.NotNil(t, trBefore)
	assert.Equal(t, int64(24516), trBefore.OwnerBalance.ReservedCents)
	assert.Equal(t, int64(181419), trBefore.OwnerBalance.AvailableCents()) // 176516 + 4903 leaked!

	// Configure active BUNDLED UtilityAccounts including Seguradora for seguro_fianca
	utilityRepo := &bundledTestUtilityRepo{
		accounts: []*utility_account.UtilityAccount{
			{ID: "u-condo", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "condominio", ResponsibleParty: utility_account.ResponsibleTenant, Provider: "Condo", Status: utility_account.StatusActive},
			{ID: "u-iptu", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "iptu", ResponsibleParty: utility_account.ResponsibleTenant, Provider: "Pref Muni", Status: utility_account.StatusActive},
			{ID: "u-seguro", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "seguro_fianca", ResponsibleParty: utility_account.ResponsibleTenant, Provider: "Seguradora", Status: utility_account.StatusActive},
		},
	}
	chargeRepo := &bundledTestChargeRepo{charges: []*charge.Charge{cPaid, cPending}}
	cfgSvc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, chargeRepo, nil)
	cfgSvc.SetUtilityAccounts(utilityRepo)
	cfgSvc.SetTransferHook(hook)

	res, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 1, res.PaidChargesReclassified)
	assert.Equal(t, 1, res.PendingChargesUpdated)
	assert.Equal(t, 1, res.ManagedBillsCreated)
	assert.Equal(t, 0, res.ManagedBillsCancelled)
	require.Len(t, res.Warnings, 1)
	assert.True(t, strings.Contains(res.Warnings[0], "49.03"))

	// Now 3 ManagedBills exist; seguro_fianca was created with Creditor="Seguradora" and Amount=4903
	assert.Equal(t, 3, len(billRepo.byID))
	var seguroBill *managed_bill.ManagedBill
	for _, b := range billRepo.byID {
		if b.Component == "seguro_fianca" {
			seguroBill = b
		}
	}
	require.NotNil(t, seguroBill)
	assert.Equal(t, "Seguradora", seguroBill.Creditor)
	assert.Equal(t, int64(4903), seguroBill.AmountCents)

	// Transfer ReservedCents increased to 24516+4903=29419 and AvailableCents returned strictly to 176516!
	trAfter, err := transferRepo.GetBySourceChargeID(ctx, tenantID, cPaid.ID)
	require.NoError(t, err)
	require.NotNil(t, trAfter)
	assert.Equal(t, int64(29419), trAfter.OwnerBalance.ReservedCents)
	assert.Equal(t, int64(176516), trAfter.OwnerBalance.AvailableCents())

	// Running SyncBundledBills a second time is strictly idempotent
	resRetry, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 0, resRetry.PaidChargesReclassified)
	assert.Equal(t, 0, resRetry.PendingChargesUpdated)
	assert.Equal(t, 0, resRetry.ManagedBillsCreated)
	assert.Equal(t, 3, len(billRepo.byID))

	// Pending charge received insurer_payable (2.1.09) while legacy paid charge preserved its owner_payable metadata
	for _, li := range cPending.LineItems {
		if li.SourceID == "seguro_fianca" {
			assert.Equal(t, charge.AllocationTypeInsurerPayable, li.AllocationType)
		}
	}
}

func TestBuildAndPayRentalCharge_RoutesGuaranteePremiumsToInsurerPayable(t *testing.T) {
	ctx := context.Background()
	start := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2027, 12, 31, 0, 0, 0, 0, time.UTC)
	due := time.Date(2027, 2, 10, 0, 0, 0, 0, time.UTC)
	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-insurer", TenantID: "tenant-i", PropertyID: "prop-i", ContractID: "contract-i",
		TenantPartyID: "payer-i", OwnerID: "owner-i", StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 300000, AdminFeePercent: 10,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 60000, Enabled: true},
			{Key: "seguro_fianca", Description: "Seguro-fiança", AmountCents: 28000, Enabled: true},
			{Key: "garantia_digital", Description: "Garantia digital", AmountCents: 12000, Enabled: true},
		},
	}
	svc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, &bundledTestChargeRepo{}, nil)
	charges, err := svc.buildCharges(ctx, cfg)
	require.NoError(t, err)
	require.NotEmpty(t, charges)

	c := charges[0]
	for _, li := range c.LineItems {
		if li.SourceID == "seguro_fianca" || li.SourceID == "garantia_digital" {
			assert.Equal(t, charge.SettlementModeDirectLiquidation, li.SettlementMode)
			assert.Equal(t, charge.AllocationTypeInsurerPayable, li.AllocationType)
		}
	}
	totalCents := c.TotalAmount.Cents()
	method, allocations, err := NewEconomicAllocationService(nil).BuildPaymentAllocations(ctx, c, "pay-insurer", totalCents)
	require.NoError(t, err)
	_, err = c.ApplyPaymentWithAllocations("pay-insurer", float64(totalCents)/100, "PIX", time.Now().UTC(), method, allocations)
	require.NoError(t, err)

	entry, err := newAllocatedPaymentJournalEntry(c, &c.Payments[0])
	require.NoError(t, err)
	var insurerLedgerCents int64
	for _, leg := range entry.Legs[1:] {
		acct, ok := journal.ClassifyLegAccount(leg)
		if ok && acct.Code == journal.CodeInsurerPayable {
			insurerLedgerCents += leg.AmountCents
		}
	}
	assert.Equal(t, int64(40000), insurerLedgerCents)

	transferRepo := &chargeIdentityTransferRepo{}
	billRepo := newFakeManagedBillRepo()
	hook := NewTransferChargeHook(NewTransferService(transferRepo), nil).
		WithManagedBillService(NewManagedBillService(billRepo, transferRepo))
	require.NoError(t, hook.EnsureMonthlyForChargePaid(ctx, c))

	tr, err := transferRepo.GetBySourceChargeID(ctx, cfg.TenantID, c.ID)
	require.NoError(t, err)
	require.NotNil(t, tr)
	// OwnerBalance holds only rent net of admin fee (270000) + condominio (60000) = 330000.
	assert.Equal(t, int64(330000), tr.OwnerBalance.TotalCents)
	assert.Equal(t, int64(60000), tr.OwnerBalance.ReservedCents)
	assert.Equal(t, int64(270000), tr.OwnerBalance.AvailableCents())
	// Only condominio becomes an owner-funded ManagedBill.
	require.Len(t, billRepo.byID, 1)
	for _, b := range billRepo.byID {
		assert.Equal(t, "condominio", b.Component)
	}
}

func TestUtilityAccountCreateAndUpdateSynchronizesPendingBundledCharges(t *testing.T) {
	ctx := context.Background()
	start := time.Now().AddDate(0, 0, 5)
	end := start.AddDate(1, 0, 0)
	due := start.AddDate(0, 1, 0)
	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-sync", TenantID: "t1", PropertyID: "p1", ContractID: "c1",
		TenantPartyID: "tp1", OwnerID: "o1", StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 300000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "seguro_fianca", Description: "Seguro Fiança", AmountCents: 8000, Enabled: true},
		},
	}
	chargeRepo := &bundledTestChargeRepo{}
	utilityRepo := &bundledTestUtilityRepo{}
	cfgSvc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, chargeRepo, nil)
	cfgSvc.SetUtilityAccounts(utilityRepo)

	// Generate initial pending charges before UtilityAccount exists -> seguro_fianca defaults to DirectLiquidation + insurer_payable (2.1.09)
	_, _, err := cfgSvc.CreateAndGenerateCharges(ctx, cfg.ContractID, cfg.TenantID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, start, end, due, cfg.FirstChargeType, 10, 300000)
	require.NoError(t, err)
	require.NotEmpty(t, chargeRepo.charges)
	for _, item := range chargeRepo.charges[1].LineItems {
		if item.SourceID == "seguro_fianca" {
			assert.Equal(t, charge.SettlementModeDirectLiquidation, item.SettlementMode)
			assert.Equal(t, charge.AllocationTypeInsurerPayable, item.AllocationType)
		}
	}

	utilitySvc := NewUtilityAccountService(utilityRepo).WithBundledChargeSync(cfgSvc)
	acc, err := utilitySvc.Create(ctx, "t1", CreateUtilityAccountInput{
		ContractID: "c1", PropertyID: "p1", Type: utility_account.TypeSeguro,
		Provider: "Seguradora Alpha", ResponsibleParty: utility_account.ResponsibleTenant,
		EstimatedAmount: 8000, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "seguro_fianca",
	})
	require.NoError(t, err)
	for _, item := range chargeRepo.charges[1].LineItems {
		if item.SourceID == "seguro_fianca" {
			assert.Equal(t, charge.SettlementModeDirectLiquidation, item.SettlementMode)
			assert.Equal(t, charge.AllocationTypeInsurerPayable, item.AllocationType)
			assert.Equal(t, "Seguradora Alpha", item.CreditorName)
		}
	}

	// Changing responsibility explicitly to OWNER overrides future pending charges to Collection
	ownerParty := utility_account.ResponsibleOwner
	_, err = utilitySvc.Update(ctx, "t1", acc.ID, UpdateUtilityAccountInput{ResponsibleParty: &ownerParty})
	require.NoError(t, err)
	for _, item := range chargeRepo.charges[1].LineItems {
		if item.SourceID == "seguro_fianca" {
			assert.Equal(t, charge.SettlementModeCollection, item.SettlementMode)
			assert.Empty(t, item.AllocationType)
		}
	}
}

func TestSyncBundledBillsCancelsUnpaidBillWhenAccountMovesToOwnerAndSkipsProcessedTransfer(t *testing.T) {
	ctx := context.Background()
	tenantID, ownerID, propID, contractID, payerID := "tenant-1", "owner-1", "prop-1", "contract-cancel", "payer-1"
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2027, 12, 1, 0, 0, 0, 0, time.UTC)
	due := time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)

	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-cancel", TenantID: tenantID, PropertyID: propID, ContractID: contractID,
		TenantPartyID: payerID, OwnerID: ownerID, StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 300000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "iptu", Description: "IPTU", AmountCents: 10000, Enabled: true},
		},
	}

	c1, err := charge.NewWithLineItems(contractID, payerID, ownerID, propID, tenantID,
		charge.TypeRent, "Aluguel + IPTU", "2026-12", 3100, due, []charge.LineItem{
			{Description: "Aluguel", AmountCents: 270000, SourceType: "rental_base", SourceID: cfg.ID, EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Taxa de administração", AmountCents: 30000, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: tenantID, SettlementMode: charge.SettlementModeCollection, AllocationType: charge.AllocationTypeRevenue, RuleVersionID: "r1"},
			{Description: "IPTU", AmountCents: 10000, SourceType: "rental_bundled_item", SourceID: "iptu", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
		})
	require.NoError(t, err)
	m1, a1, err := NewEconomicAllocationService(nil).BuildPaymentAllocations(ctx, c1, "p1", 310000)
	require.NoError(t, err)
	_, err = c1.ApplyPaymentWithAllocations("p1", 3100, "PIX", time.Now(), m1, a1)
	require.NoError(t, err)

	// Second paid charge whose transfer is already PROCESSED must be skipped safely
	due2 := due.AddDate(0, 1, 0)
	c2, err := charge.NewWithLineItems(contractID, payerID, ownerID, propID, tenantID,
		charge.TypeRent, "Aluguel + IPTU", "2027-01", 3100, due2, []charge.LineItem{
			{Description: "Aluguel", AmountCents: 270000, SourceType: "rental_base", SourceID: cfg.ID, EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Taxa de administração", AmountCents: 30000, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: tenantID, SettlementMode: charge.SettlementModeCollection, AllocationType: charge.AllocationTypeRevenue, RuleVersionID: "r1"},
			{Description: "IPTU", AmountCents: 10000, SourceType: "rental_bundled_item", SourceID: "iptu", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, RuleVersionID: "r1"},
		})
	require.NoError(t, err)
	m2, a2, err := NewEconomicAllocationService(nil).BuildPaymentAllocations(ctx, c2, "p2", 310000)
	require.NoError(t, err)
	_, err = c2.ApplyPaymentWithAllocations("p2", 3100, "PIX", time.Now(), m2, a2)
	require.NoError(t, err)

	transferRepo := &chargeIdentityTransferRepo{}
	billRepo := newFakeManagedBillRepo()
	transferSvc := NewTransferService(transferRepo)
	billSvc := NewManagedBillService(billRepo, transferRepo)
	hook := NewTransferChargeHook(transferSvc, nil).WithManagedBillService(billSvc)
	require.NoError(t, hook.EnsureMonthlyForChargePaid(ctx, c1))
	require.NoError(t, hook.EnsureMonthlyForChargePaid(ctx, c2))

	tr2, err := transferRepo.GetBySourceChargeID(ctx, tenantID, c2.ID)
	require.NoError(t, err)
	require.NoError(t, tr2.Approve("op-1", "Op"))
	require.NoError(t, tr2.Process("op-2", "Op2"))
	require.NoError(t, transferRepo.Update(ctx, tr2))

	// Move IPTU utility to OWNER -> IPTU in c1 must cancel APPROVED/RESERVED bill and release to AvailableCents
	utilityRepo := &bundledTestUtilityRepo{
		accounts: []*utility_account.UtilityAccount{
			{ID: "u-iptu", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "iptu", ResponsibleParty: utility_account.ResponsibleOwner, Provider: "Pref", Status: utility_account.StatusActive},
		},
	}
	cfgSvc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, &bundledTestChargeRepo{charges: []*charge.Charge{c1, c2}}, nil)
	cfgSvc.SetUtilityAccounts(utilityRepo)
	cfgSvc.SetTransferHook(hook)

	res, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 1, res.ManagedBillsCancelled)
	require.Len(t, res.SkippedCharges, 1)
	assert.True(t, strings.Contains(res.SkippedCharges[0], "PROCESSED"))

	tr1, err := transferRepo.GetBySourceChargeID(ctx, tenantID, c1.ID)
	require.NoError(t, err)
	assert.Equal(t, int64(0), tr1.OwnerBalance.ReservedCents)
	assert.Equal(t, int64(280000), tr1.OwnerBalance.AvailableCents())
}

func TestSyncBundledBills_ReopensCancelledBillAndUpdatesLineItemsAcrossTransitions(t *testing.T) {
	ctx := context.Background()
	tenantID, ownerID, propID, contractID, payerID := "tenant-1", "owner-1", "prop-1", "contract-reopen", "payer-1"
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2027, 12, 1, 0, 0, 0, 0, time.UTC)
	due := time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)

	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-reopen", TenantID: tenantID, PropertyID: propID, ContractID: contractID,
		TenantPartyID: payerID, OwnerID: ownerID, StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 320000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 30000, Enabled: true},
			{Key: "iptu", Description: "IPTU", AmountCents: 8000, Enabled: true},
		},
	}

	c1, err := charge.NewWithLineItems(contractID, payerID, ownerID, propID, tenantID,
		charge.TypeRent, "Aluguel + Encargos", "2026-12", 3580, due, []charge.LineItem{
			{Description: "Aluguel", AmountCents: 288000, SourceType: "rental_base", SourceID: cfg.ID, EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "Taxa de administração", AmountCents: 32000, SourceType: "rental_bundled_item", SourceID: "admin_fee", EconomicOwnerID: tenantID, SettlementMode: charge.SettlementModeCollection, AllocationType: charge.AllocationTypeRevenue, RuleVersionID: "r1"},
			{Description: "Condomínio", AmountCents: 30000, SourceType: "rental_bundled_item", SourceID: "condominio", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeCollection, RuleVersionID: "r1"},
			{Description: "IPTU", AmountCents: 8000, SourceType: "rental_bundled_item", SourceID: "iptu", EconomicOwnerID: ownerID, SettlementMode: charge.SettlementModeDirectLiquidation, CreditorName: "Prefeitura Inicial", RuleVersionID: "r1"},
		})
	require.NoError(t, err)
	m1, a1, err := NewEconomicAllocationService(nil).BuildPaymentAllocations(ctx, c1, "p1", 358000)
	require.NoError(t, err)
	_, err = c1.ApplyPaymentWithAllocations("p1", 3580, "PIX", time.Now(), m1, a1)
	require.NoError(t, err)

	transferRepo := &chargeIdentityTransferRepo{}
	billRepo := newFakeManagedBillRepo()
	transferSvc := NewTransferService(transferRepo)
	billSvc := NewManagedBillService(billRepo, transferRepo)
	hook := NewTransferChargeHook(transferSvc, nil).WithManagedBillService(billSvc)
	require.NoError(t, hook.EnsureMonthlyForChargePaid(ctx, c1))
	require.Len(t, billRepo.byID, 1)

	// Step 1: Move iptu to OWNER (cancels ManagedBill AND must clear SettlementMode/CreditorName on LineItem)
	utilityRepo := &bundledTestUtilityRepo{
		accounts: []*utility_account.UtilityAccount{
			{ID: "u-cond", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "condominio", ResponsibleParty: utility_account.ResponsibleOwner, Provider: "Condo", Status: utility_account.StatusActive},
			{ID: "u-iptu", TenantID: tenantID, ContractID: contractID, BillingMode: utility_account.BillingModeBundled, BundledItemKey: "iptu", ResponsibleParty: utility_account.ResponsibleOwner, Provider: "Prefeitura Inicial", Status: utility_account.StatusActive},
		},
	}
	cfgSvc := NewRentalChargeConfigService(&bundledTestConfigRepo{cfg: cfg}, &bundledTestChargeRepo{charges: []*charge.Charge{c1}}, nil)
	cfgSvc.SetUtilityAccounts(utilityRepo)
	cfgSvc.SetTransferHook(hook)

	res1, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 1, res1.ManagedBillsCancelled)
	assert.Equal(t, 1, res1.PaidChargesReclassified)
	for _, li := range c1.LineItems {
		if li.SourceID == "iptu" {
			assert.Equal(t, charge.SettlementModeCollection, li.SettlementMode)
			assert.Empty(t, li.CreditorName)
		}
	}

	// Step 2: Move iptu BACK to TENANT and rename creditor -> must REOPEN same bill row (count stays 1!) and restore ReservedCents
	utilityRepo.accounts[1].ResponsibleParty = utility_account.ResponsibleTenant
	utilityRepo.accounts[1].Provider = "Prefeitura SP"
	res2, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 1, res2.PaidChargesReclassified)
	assert.Equal(t, 1, res2.ManagedBillsCreated)
	assert.Len(t, billRepo.byID, 1)
	for _, b := range billRepo.byID {
		assert.Equal(t, managed_bill.StatusReserved, b.Status)
		assert.Equal(t, "Prefeitura SP", b.Creditor)
	}
	tr1, err := transferRepo.GetBySourceChargeID(ctx, tenantID, c1.ID)
	require.NoError(t, err)
	assert.Equal(t, int64(8000), tr1.OwnerBalance.ReservedCents)

	// Step 3: Toggle both in reverse (iptu -> OWNER cancelled, condominio -> TENANT created) on next sync
	utilityRepo.accounts[0].ResponsibleParty = utility_account.ResponsibleTenant
	utilityRepo.accounts[0].Provider = "Condo Sol"
	utilityRepo.accounts[1].ResponsibleParty = utility_account.ResponsibleOwner
	res3, err := cfgSvc.SyncBundledBills(ctx, tenantID, cfg.ID, "admin-1")
	require.NoError(t, err)
	assert.Equal(t, 1, res3.ManagedBillsCancelled)
	assert.Equal(t, 1, res3.ManagedBillsCreated)
	trAfter, err := transferRepo.GetBySourceChargeID(ctx, tenantID, c1.ID)
	require.NoError(t, err)
	assert.Equal(t, int64(30000), trAfter.OwnerBalance.ReservedCents)
}

func TestUtilityAccount_ApplyProRataBidirectionalSyncAndAmendmentChain(t *testing.T) {
	ctx := context.Background()
	start := time.Date(2027, 1, 16, 0, 0, 0, 0, time.UTC) // half-month January (16..31 = 16/31)
	end := time.Date(2028, 1, 15, 0, 0, 0, 0, time.UTC)
	due := time.Date(2027, 2, 10, 0, 0, 0, 0, time.UTC)

	cfg := &rental_charge_config.RentalChargeConfig{
		ID: "cfg-prorata", TenantID: "t1", PropertyID: "p1", ContractID: "amend-1",
		TenantPartyID: "tp1", OwnerID: "o1", StartDate: start, EndDate: end,
		FirstChargeDate: due, FirstChargeType: rental_charge_config.SameMonthProRata,
		ProRataPolicy: rental_charge_config.ProRataPolicyActualActual, DefaultDueDay: 10,
		MonthlyAmount: 310000,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: 31000, Enabled: true},
		},
	}

	r, err := rental.New("t1", "deal-1", "orig-1", "p1", "tp1", "o1", "", start, end, 310000)
	require.NoError(t, err)
	r.ApplyAmendment("amend-1", start, end, 310000)

	chargeRepo := &bundledTestChargeRepo{}
	cfgRepo := &bundledTestConfigRepo{cfg: cfg}
	utilityRepo := &bundledTestUtilityRepo{}

	cfgSvc := NewRentalChargeConfigService(cfgRepo, chargeRepo, nil)
	cfgSvc.SetUtilityAccounts(utilityRepo)
	utilitySvc := NewUtilityAccountService(utilityRepo).
		WithRentalRepo(&stubUtilityRentalRepo{r: r}).
		WithBundledChargeSync(cfgSvc)

	_, _, err = cfgSvc.CreateAndGenerateCharges(ctx, cfg.ContractID, cfg.TenantID, cfg.TenantPartyID, cfg.OwnerID, cfg.PropertyID, start, end, due, cfg.FirstChargeType, 10, 310000)
	require.NoError(t, err)
	// Initially condominio uses pro-rata default: 16/31 of 31000 = 16000
	var firstCondCents int64
	for _, li := range chargeRepo.charges[0].LineItems {
		if li.SourceID == "condominio" {
			firstCondCents = li.AmountCents
		}
	}
	assert.Equal(t, int64(16000), firstCondCents)

	// Create BUNDLED account on superseded orig-1 with ApplyProRata=false -> must sync active amend-1 config & charges to integral 31000
	noProRata := false
	acc, err := utilitySvc.Create(ctx, "t1", CreateUtilityAccountInput{
		ContractID: "orig-1", PropertyID: "p1", Type: utility_account.TypeCondominio,
		Provider: "Condo Integral", ResponsibleParty: utility_account.ResponsibleAgency,
		EstimatedAmount: 31000, BillingMode: utility_account.BillingModeBundled,
		BundledItemKey: "condominio", ApplyProRata: &noProRata,
	})
	require.NoError(t, err)
	require.NotNil(t, acc.ApplyProRata)
	assert.False(t, *acc.ApplyProRata)
	require.NotNil(t, cfg.BundledItems[0].ApplyProRata)
	assert.False(t, *cfg.BundledItems[0].ApplyProRata)

	var updatedFirstCondCents int64
	for _, li := range chargeRepo.charges[0].LineItems {
		if li.SourceID == "condominio" {
			updatedFirstCondCents = li.AmountCents
		}
	}
	assert.Equal(t, int64(31000), updatedFirstCondCents)

	// Toggle back to true on UtilityAccount -> returns first month to pro-rata 16000
	yesProRata := true
	_, err = utilitySvc.Update(ctx, "t1", acc.ID, UpdateUtilityAccountInput{ApplyProRata: &yesProRata})
	require.NoError(t, err)
	for _, li := range chargeRepo.charges[0].LineItems {
		if li.SourceID == "condominio" {
			updatedFirstCondCents = li.AmountCents
		}
	}
	assert.Equal(t, int64(16000), updatedFirstCondCents)
}
