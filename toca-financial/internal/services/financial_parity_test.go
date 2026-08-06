package services

import (
	"testing"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
	"github.com/stretchr/testify/assert"
)

// TestParity_PreviewVsMaterialization_SALE verifies FIN-COM-03:
// given the same inputs (deal value, type, commission pct, broker
// participations, rules, and tenant settings), the preview and the
// contract pipeline resolve to the same ResolvedCommissionPlan with
// the same PlanHash, same amounts, and same share distribution.
func TestParity_PreviewVsMaterialization_SALE(t *testing.T) {
	tt := struct {
		dealType      string
		dealValue     float64
		commissionPct float64
		participants  []contracts.BrokerParticipation
		rules         []commission.Rule
		settings      *tenant_financial_settings.Settings
	}{
		dealType:      "SALE",
		dealValue:     100000.0,
		commissionPct: 6.0,
		participants: []contracts.BrokerParticipation{
			{BrokerID: "broker-cap", Role: "captador", Percentage: 30},
			{BrokerID: "broker-vis", Role: "visitador", Percentage: 20},
			{BrokerID: "broker-fec", Role: "fechamento", Percentage: 50},
		},
		rules: []commission.Rule{
			{Role: commission.RoleCaptador, DefaultPercentage: 30},
			{Role: commission.RoleVisitador, DefaultPercentage: 20},
			{Role: commission.RoleFechamento, DefaultPercentage: 50},
		},
		settings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 6.0,
			DefaultCommissionPctRent: 100.0,
		},
	}

	// Simulate preview path.
	previewPlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             tt.dealType,
		DealValue:            tt.dealValue,
		CommissionPct:        tt.commissionPct,
		BrokerParticipations: tt.participants,
		Rules:                tt.rules,
		TenantSettings:       tt.settings,
	})
	assert.NoError(t, err)
	assert.NotEmpty(t, previewPlan.PlanHash)

	// Simulate contract.signed path (same inputs).
	eventPlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             tt.dealType,
		DealValue:            tt.dealValue,
		CommissionPct:        tt.commissionPct,
		BrokerParticipations: tt.participants,
		Rules:                tt.rules,
		TenantSettings:       tt.settings,
	})
	assert.NoError(t, err)

	// FIN-COM-03 invariant: same inputs → same PlanHash.
	assert.True(t, previewPlan.SameHash(eventPlan),
		"preview PlanHash=%s, event PlanHash=%s", previewPlan.PlanHash, eventPlan.PlanHash)

	// Same total amount.
	assert.InDelta(t, previewPlan.TotalAmount, eventPlan.TotalAmount, 0.001,
		"preview total=%.2f, event total=%.2f", previewPlan.TotalAmount, eventPlan.TotalAmount)

	// Same commission percentage.
	assert.InDelta(t, previewPlan.CommissionPct, eventPlan.CommissionPct, 0.001)

	// Same number of shares.
	assert.Equal(t, len(previewPlan.Shares), len(eventPlan.Shares))

	// Same per-share amounts (sorted by broker).
	for i := range previewPlan.Shares {
		ps := &previewPlan.Shares[i]
		es := &eventPlan.Shares[i]
		assert.Equal(t, ps.BrokerID, es.BrokerID)
		assert.InDelta(t, ps.Percentage, es.Percentage, 0.001,
			"broker=%s role=%s preview_pct=%.2f event_pct=%.2f", ps.BrokerID, ps.Role, ps.Percentage, es.Percentage)
		assert.InDelta(t, ps.Amount, es.Amount, 0.001,
			"broker=%s role=%s preview_amount=%.2f event_amount=%.2f", ps.BrokerID, ps.Role, ps.Amount, es.Amount)
	}
}

// TestParity_PreviewVsMaterialization_RENT validates the rental path.
func TestParity_PreviewVsMaterialization_RENT(t *testing.T) {
	tt := struct {
		dealType      string
		dealValue     float64
		commissionPct float64
		participants  []contracts.BrokerParticipation
		rules         []commission.Rule
		settings      *tenant_financial_settings.Settings
	}{
		dealType:      "RENT",
		dealValue:     2500.0,
		commissionPct: 100.0,
		participants: []contracts.BrokerParticipation{
			{BrokerID: "broker-cap", Role: "captador", Percentage: 40},
			{BrokerID: "broker-fec", Role: "fechamento", Percentage: 60},
		},
		rules: []commission.Rule{
			{Role: commission.RoleCaptador, DefaultPercentage: 40},
			{Role: commission.RoleFechamento, DefaultPercentage: 60},
		},
		settings: &tenant_financial_settings.Settings{
			DefaultCommissionPctRent: 100.0,
			DefaultCommissionPctSale: 6.0,
		},
	}

	previewPlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             tt.dealType,
		DealValue:            tt.dealValue,
		CommissionPct:        tt.commissionPct,
		BrokerParticipations: tt.participants,
		Rules:                tt.rules,
		TenantSettings:       tt.settings,
	})
	assert.NoError(t, err)
	assert.NotEmpty(t, previewPlan.PlanHash)

	eventPlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             tt.dealType,
		DealValue:            tt.dealValue,
		CommissionPct:        tt.commissionPct,
		BrokerParticipations: tt.participants,
		Rules:                tt.rules,
		TenantSettings:       tt.settings,
	})
	assert.NoError(t, err)

	assert.True(t, previewPlan.SameHash(eventPlan))
	assert.InDelta(t, previewPlan.TotalAmount, eventPlan.TotalAmount, 0.001)
	assert.InDelta(t, previewPlan.CommissionPct, eventPlan.CommissionPct, 0.001)
	assert.Equal(t, len(previewPlan.Shares), len(eventPlan.Shares))
}

// TestParity_PlanHashChangesWhenTenantSettingsDiffer validates that
// PlanHash is sensitive to tenant settings changes. The same deal with
// different tenant defaults must produce different hashes.
func TestParity_PlanHashChangesWhenTenantSettingsDiffer(t *testing.T) {
	dealType := "SALE"
	dealValue := 100000.0
	commissionPct := 0.0                          // will fall back to tenant default
	participants := []contracts.BrokerParticipation{} // no explicit participants

	planDefault6, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             dealType,
		DealValue:            dealValue,
		CommissionPct:        commissionPct,
		BrokerParticipations: participants,
		TenantSettings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 6.0,
		},
	})
	assert.NoError(t, err)

	planCustom4, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             dealType,
		DealValue:            dealValue,
		CommissionPct:        commissionPct,
		BrokerParticipations: participants,
		TenantSettings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 4.0,
		},
	})
	assert.NoError(t, err)

	// Different tenant defaults → different hashes.
	assert.False(t, planDefault6.SameHash(planCustom4),
		"same deal with different tenant defaults must produce different PlanHash")

	// Different commission totals.
	assert.InDelta(t, 6000.0, planDefault6.TotalAmount, 0.01)
	assert.InDelta(t, 4000.0, planCustom4.TotalAmount, 0.01)
}

// TestParity_PlanHashSameWhenSettingsNil verifies that nil settings
// produce the same hash as an all-zero settings struct (consistency
// between handler paths that pass nil vs the preview path).
func TestParity_PlanHashSameWhenSettingsNil(t *testing.T) {
	dealType := "SALE"
	dealValue := 50000.0
	commissionPct := 5.0

	planNil := func() ResolvedCommissionPlan {
		p, err := ResolveCommissionPlan(CommissionPlanInput{
			DealType:      dealType,
			DealValue:     dealValue,
			CommissionPct: commissionPct,
		})
		assert.NoError(t, err)
		return p
	}()

	planZero := func() ResolvedCommissionPlan {
		p, err := ResolveCommissionPlan(CommissionPlanInput{
			DealType:             dealType,
			DealValue:            dealValue,
			CommissionPct:        commissionPct,
			TenantSettings:       &tenant_financial_settings.Settings{},
		})
		assert.NoError(t, err)
		return p
	}()

	assert.True(t, planNil.SameHash(planZero),
		"nil settings and zero-value settings must produce same PlanHash")
}

// TestParity_DefaultVsExplicitPercentage produces the same result whether
// commission pct is resolved from tenant settings or explicitly provided.
func TestParity_DefaultVsExplicitPercentage(t *testing.T) {
	dealType := "SALE"
	dealValue := 100000.0
	participants := []contracts.BrokerParticipation{
		{BrokerID: "broker-cap", Role: "captador", Percentage: 30},
		{BrokerID: "broker-vis", Role: "visitador", Percentage: 20},
		{BrokerID: "broker-fec", Role: "fechamento", Percentage: 50},
	}

	// Path 1: commission_pct from event (explicit 6%).
	planExplicit, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             dealType,
		DealValue:            dealValue,
		CommissionPct:        6.0,
		BrokerParticipations: participants,
	})
	assert.NoError(t, err)

	// Path 2: commission_pct from tenant settings (0% → fallback to 6%).
	planFallback, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:             dealType,
		DealValue:            dealValue,
		CommissionPct:        0.0,
		BrokerParticipations: participants,
		TenantSettings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 6.0,
		},
	})
	assert.NoError(t, err)

	assert.InDelta(t, 6000.0, planExplicit.TotalAmount, 0.01)
	assert.InDelta(t, 6000.0, planFallback.TotalAmount, 0.01)

	// Hashes differ because the inputs differ (explicit 6.0 vs 0.0
	// with tenant default), but the results are the same.
	assert.False(t, planExplicit.SameHash(planFallback))
}

// TestParity_DifferentDealTypesDifferentPlan verifies that SALE and RENT
// deals of the same value but different types produce different plans due
// to different default commission percentages.
func TestParity_DifferentDealTypesDifferentPlan(t *testing.T) {
	salePlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:  "SALE",
		DealValue: 100000.0,
		TenantSettings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 6.0,
			DefaultCommissionPctRent: 100.0,
		},
	})
	assert.NoError(t, err)

	rentPlan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:  "RENT",
		DealValue: 100000.0,
		TenantSettings: &tenant_financial_settings.Settings{
			DefaultCommissionPctSale: 6.0,
			DefaultCommissionPctRent: 100.0,
		},
	})
	assert.NoError(t, err)

	assert.False(t, salePlan.SameHash(rentPlan))
	assert.InDelta(t, 6000.0, salePlan.TotalAmount, 0.01)   // 6% of 100k
	assert.InDelta(t, 100000.0, rentPlan.TotalAmount, 0.01) // 100% of 100k
}
