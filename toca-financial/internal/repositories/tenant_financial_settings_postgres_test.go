package repositories

import (
	"encoding/json"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
)

func TestFillFinancialSettingsDefaultsPreservesExplicitZeroAndFalse(t *testing.T) {
	metadata := []byte(`{
		"tenant_id":"tenant-1",
		"default_late_fee_pct":0,
		"default_monthly_interest_pct":0,
		"default_due_day":10,
		"default_commission_pct_rent":0,
		"default_commission_pct_sale":0,
		"default_currency":"BRL",
		"payout_proof_required":false,
		"admin_fee_pct":0
	}`)
	var settings tenant_financial_settings.Settings
	if err := json.Unmarshal(metadata, &settings); err != nil {
		t.Fatalf("unmarshal settings: %v", err)
	}
	if err := fillDefaults(&settings, metadata); err != nil {
		t.Fatalf("fill defaults: %v", err)
	}

	if settings.DefaultCommissionPctSale != 0 || settings.DefaultCommissionPctRent != 0 {
		t.Fatalf("explicit zero commission must be preserved: %+v", settings)
	}
	if settings.DefaultLateFeePct != 0 || settings.DefaultMonthlyInterestPct != 0 || settings.AdminFeePct != 0 {
		t.Fatalf("explicit zero rates must be preserved: %+v", settings)
	}
	if settings.PayoutProofRequired {
		t.Fatal("explicit payout_proof_required=false must be preserved")
	}
}

func TestFillFinancialSettingsDefaultsOnlyBackfillsMissingKeys(t *testing.T) {
	metadata := []byte(`{"tenant_id":"tenant-1"}`)
	var settings tenant_financial_settings.Settings
	if err := json.Unmarshal(metadata, &settings); err != nil {
		t.Fatalf("unmarshal settings: %v", err)
	}
	if err := fillDefaults(&settings, metadata); err != nil {
		t.Fatalf("fill defaults: %v", err)
	}

	defaults := tenant_financial_settings.New("tenant-1")
	if settings.DefaultCommissionPctSale != defaults.DefaultCommissionPctSale ||
		settings.DefaultCommissionPctRent != defaults.DefaultCommissionPctRent ||
		settings.DefaultLateFeePct != defaults.DefaultLateFeePct ||
		settings.DefaultMonthlyInterestPct != defaults.DefaultMonthlyInterestPct ||
		settings.DefaultDueDay != defaults.DefaultDueDay ||
		settings.DefaultCurrency != defaults.DefaultCurrency ||
		settings.PayoutProofRequired != defaults.PayoutProofRequired ||
		settings.AdminFeePct != defaults.AdminFeePct {
		t.Fatalf("missing keys were not backfilled from defaults: got=%+v want=%+v", settings, defaults)
	}
}
