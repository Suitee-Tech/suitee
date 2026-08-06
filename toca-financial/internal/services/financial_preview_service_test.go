package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type staticPreviewSettingsRepo struct {
	settings *tenant_financial_settings.Settings
}

func (r *staticPreviewSettingsRepo) Get(_ context.Context, _ string) (*tenant_financial_settings.Settings, error) {
	return r.settings, nil
}

func (r *staticPreviewSettingsRepo) Upsert(_ context.Context, settings *tenant_financial_settings.Settings) error {
	r.settings = settings
	return nil
}

func TestFinancialPreviewUsesTenantDefaultCommissionPercentage(t *testing.T) {
	tests := []struct {
		name          string
		dealType      string
		expectedPct   float64
		expectedCents int64
	}{
		{name: "sale", dealType: "SALE", expectedPct: 7.5, expectedCents: 7500},
		{name: "rent", dealType: "RENT", expectedPct: 80, expectedCents: 80000},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			settings := tenant_financial_settings.New("tenant-1")
			settings.DefaultCommissionPctSale = 7.5
			settings.DefaultCommissionPctRent = 80
			settingsService := NewTenantFinancialSettingsService(&staticPreviewSettingsRepo{settings: settings})
			previewService := NewFinancialPreviewService(
				nil,
				NewRentalChargeConfigService(nil, nil, nil),
				NewSaleBillingPlanService(nil, nil),
				nil,
				settingsService,
			)

			start := time.Date(2026, time.August, 1, 0, 0, 0, 0, time.UTC)
			end := start.AddDate(0, 1, 0)
			deal := &clients.DealDTO{
				ID:            "deal-1",
				TenantID:      "tenant-1",
				Type:          tt.dealType,
				Value:         1000,
				CommissionPct: 0,
				CustomerID:    "customer-1",
				OwnerID:       "owner-1",
				PropertyID:    "property-1",
				StartDate:     &start,
				EndDate:       &end,
			}

			preview, err := previewService.previewFromDeal(context.Background(), "tenant-1", deal, "")

			require.NoError(t, err)
			require.Len(t, preview.Commissions, 1)
			assert.InDelta(t, tt.expectedPct, preview.Commissions[0].Percentage, 0.0001)
			assert.Equal(t, tt.expectedCents, preview.Commissions[0].AmountCents)
			assert.Equal(t, tt.expectedCents, preview.TotalCommissionCents)
		})
	}
}
