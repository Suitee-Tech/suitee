package rental_charge_config

import (
	"encoding/json"
	"testing"
	"time"
)

func TestRentalChargeConfigJSONUsesSnakeCase(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 8, 10, 0, 0, 0, 0, time.UTC)
	cfg := RentalChargeConfig{
		ID:                     "config-1",
		TenantID:               "tenant-1",
		PropertyID:             "property-1",
		ContractID:             "contract-1",
		TenantPartyID:          "party-1",
		OwnerID:                "owner-1",
		StartDate:              now,
		EndDate:                now.AddDate(1, 0, 0),
		FirstChargeDate:        now,
		FirstChargeType:        SameMonthProRata,
		DefaultDueDay:          10,
		MonthlyAmount:          250000,
		FirstChargePaid:        true,
		MonthlyProductRevision: 2,
		BundledItems: []BundledItem{{
			Key: "condominio", Description: "Condomínio", AmountCents: 50000, Enabled: true,
		}},
		CreatedAt: now,
		UpdatedAt: now,
	}

	payload, err := json.Marshal(cfg)
	if err != nil {
		t.Fatalf("marshal config: %v", err)
	}
	var got map[string]json.RawMessage
	if err := json.Unmarshal(payload, &got); err != nil {
		t.Fatalf("unmarshal config JSON: %v", err)
	}
	for _, key := range []string{
		"id", "tenant_id", "property_id", "contract_id", "tenant_party_id",
		"owner_id", "start_date", "end_date", "first_charge_date", "first_charge_type",
		"default_due_day", "monthly_amount", "first_charge_paid",
		"monthly_product_revision", "bundled_items", "created_at", "updated_at",
	} {
		if _, ok := got[key]; !ok {
			t.Errorf("missing snake_case JSON key %q in %s", key, payload)
		}
	}
	if _, ok := got["TenantID"]; ok {
		t.Fatalf("unexpected Go field name in JSON: %s", payload)
	}
}

func TestRentalChargeConfigUnmarshalLegacyPascalCasePreservesFinancialData(t *testing.T) {
	t.Parallel()
	payload := []byte(`{
		"ID":"config-legacy",
		"TenantID":"tenant-legacy",
		"PropertyID":"property-legacy",
		"ContractID":"contract-legacy",
		"TenantPartyID":"party-legacy",
		"OwnerID":"owner-legacy",
		"StartDate":"2026-01-10T00:00:00Z",
		"EndDate":"2027-01-10T00:00:00Z",
		"FirstChargeDate":"2026-02-10T00:00:00Z",
		"FirstChargeType":"next_month_accumulated",
		"DefaultDueDay":10,
		"MonthlyAmount":250000,
		"BaseMonthlyAmount":225000,
		"Adjustments":[{
			"event_id":"adjustment-1",
			"effective_from":"2026-07-10T00:00:00Z",
			"monthly_amount":250000,
			"occurred_at":"2026-06-01T12:00:00Z"
		}],
		"FirstChargePaid":true,
		"MonthlyProductRevision":3,
		"BundledItems":[{
			"key":"condominio",
			"description":"Condominio",
			"amount_cents":50000,
			"enabled":true
		}],
		"CreatedAt":"2026-01-01T09:00:00Z",
		"UpdatedAt":"2026-06-01T12:00:00Z"
	}`)

	var got RentalChargeConfig
	if err := json.Unmarshal(payload, &got); err != nil {
		t.Fatalf("unmarshal legacy rental charge config: %v", err)
	}

	if got.ID != "config-legacy" || got.TenantID != "tenant-legacy" || got.ContractID != "contract-legacy" {
		t.Fatalf("legacy identity was not preserved: %#v", got)
	}
	if got.PropertyID != "property-legacy" || got.TenantPartyID != "party-legacy" || got.OwnerID != "owner-legacy" {
		t.Fatalf("legacy parties were not preserved: %#v", got)
	}
	if got.MonthlyAmount != 250000 || got.BaseMonthlyAmount != 225000 || got.DefaultDueDay != 10 {
		t.Fatalf("legacy financial values were not preserved: %#v", got)
	}
	if !got.FirstChargePaid || got.MonthlyProductRevision != 3 || got.FirstChargeType != NextMonthAccumulated {
		t.Fatalf("legacy billing state was not preserved: %#v", got)
	}
	if got.StartDate.IsZero() || got.EndDate.IsZero() || got.FirstChargeDate.IsZero() || got.CreatedAt.IsZero() || got.UpdatedAt.IsZero() {
		t.Fatalf("legacy dates were not preserved: %#v", got)
	}
	if len(got.Adjustments) != 1 || got.Adjustments[0].EventID != "adjustment-1" {
		t.Fatalf("legacy adjustment was not preserved: %#v", got.Adjustments)
	}
	if len(got.BundledItems) != 1 || got.BundledItems[0].AmountCents != 50000 {
		t.Fatalf("legacy bundled items were not preserved: %#v", got.BundledItems)
	}
}

func TestRentalChargeConfigUnmarshalPrefersSnakeCaseOverLegacyKeys(t *testing.T) {
	t.Parallel()
	payload := []byte(`{
		"tenant_id":"tenant-current",
		"TenantID":"tenant-stale",
		"contract_id":"contract-current",
		"ContractID":"contract-stale",
		"monthly_amount":0,
		"MonthlyAmount":999999,
		"first_charge_paid":false,
		"FirstChargePaid":true
	}`)

	var got RentalChargeConfig
	if err := json.Unmarshal(payload, &got); err != nil {
		t.Fatalf("unmarshal mixed rental charge config: %v", err)
	}
	if got.TenantID != "tenant-current" || got.ContractID != "contract-current" {
		t.Fatalf("legacy keys overrode current identity: %#v", got)
	}
	if got.MonthlyAmount != 0 || got.FirstChargePaid {
		t.Fatalf("legacy keys overrode explicit current zero values: %#v", got)
	}
}

func TestCalculateProRataAmount(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got := CalculateProRataAmount(start, monthly)
	want := int64(70000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestCalculateFirstChargeAmount_SameMonth(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got, err := CalculateFirstChargeAmount(start, monthly, SameMonthProRata)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := int64(70000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestCalculateFirstChargeAmount_Accumulated(t *testing.T) {
	start := time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)
	monthly := int64(100000)
	got, err := CalculateFirstChargeAmount(start, monthly, NextMonthAccumulated)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := int64(170000)
	if got != want {
		t.Fatalf("expected %d, got %d", want, got)
	}
}

func TestNew_RejectsTermLessThanOneMonth(t *testing.T) {
	now := time.Now()
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, 1)
	end := start.AddDate(0, 0, 20)

	_, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err == nil {
		t.Fatalf("expected error, got nil")
	}
}

func TestNew_RejectsPastEndDate(t *testing.T) {
	now := time.Now()
	end := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, -1, 0)
	start := end.AddDate(0, -1, 0)

	_, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err == nil {
		t.Fatalf("expected error, got nil")
	}
}

func TestGetTermInMonths(t *testing.T) {
	start := time.Date(2026, 4, 16, 0, 0, 0, 0, time.UTC)
	end := time.Date(2028, 10, 16, 0, 0, 0, 0, time.UTC)

	cfg, err := New("tenant-1", "prop-1", "contract-1", "party-1", "owner-1", start, end, start, SameMonthProRata, 7, 100000)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.GetTermInMonths() != 30 {
		t.Fatalf("expected 30, got %d", cfg.GetTermInMonths())
	}
}
