package services

import (
	"context"
	"errors"
	"math"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/tenant_financial_settings"
)

type stubAdminFeeConfigRepo struct {
	created *rental_charge_config.RentalChargeConfig
	updated *rental_charge_config.RentalChargeConfig
}

func (r *stubAdminFeeConfigRepo) Create(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	cp := *cfg
	r.created = &cp
	return nil
}

func (r *stubAdminFeeConfigRepo) GetByID(_ context.Context, _, _ string) (*rental_charge_config.RentalChargeConfig, error) {
	if r.created == nil {
		return nil, nil
	}
	cp := *r.created
	return &cp, nil
}

func (r *stubAdminFeeConfigRepo) GetByContractID(_ context.Context, _, _ string) (*rental_charge_config.RentalChargeConfig, error) {
	if r.created == nil {
		return nil, nil
	}
	cp := *r.created
	return &cp, nil
}

func (r *stubAdminFeeConfigRepo) Update(_ context.Context, cfg *rental_charge_config.RentalChargeConfig) error {
	cp := *cfg
	r.updated = &cp
	r.created = &cp
	return nil
}

func (r *stubAdminFeeConfigRepo) Delete(_ context.Context, _, _ string) error { return nil }

type stubAdminFeeTenantSettingsRepo struct {
	settings *tenant_financial_settings.Settings
}

func (r *stubAdminFeeTenantSettingsRepo) Get(_ context.Context, _ string) (*tenant_financial_settings.Settings, error) {
	return r.settings, nil
}

func (r *stubAdminFeeTenantSettingsRepo) Upsert(_ context.Context, s *tenant_financial_settings.Settings) error {
	r.settings = s
	return nil
}

func TestCreateConfigOnlyWithAdminFee(t *testing.T) {
	ctx := context.Background()
	start := time.Date(2027, 1, 15, 0, 0, 0, 0, time.UTC)
	end := time.Date(2029, 7, 15, 0, 0, 0, 0, time.UTC)
	first := time.Date(2027, 2, 10, 0, 0, 0, 0, time.UTC)

	ts := tenant_financial_settings.New("tenant-1")
	ts.AdminFeePct = 10
	ts.DefaultDueDay = 10
	settingsSvc := NewTenantFinancialSettingsService(&stubAdminFeeTenantSettingsRepo{settings: ts})

	t.Run("freezes tenant default when override is nil", func(t *testing.T) {
		repo := &stubAdminFeeConfigRepo{}
		svc := NewRentalChargeConfigService(repo, nil, nil)
		svc.SetTenantSettings(settingsSvc)

		cfg, err := svc.CreateConfigOnly(ctx, "c-1", "tenant-1", "tp-1", "o-1", "p-1", start, end, first, rental_charge_config.SameMonthProRata, 0, 320000)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.AdminFeePercent != 10 || !cfg.AdminFeeConfigured {
			t.Fatalf("expected AdminFeePercent=10 configured=true, got %.2f (%v)", cfg.AdminFeePercent, cfg.AdminFeeConfigured)
		}
		if cfg.DefaultDueDay != 10 {
			t.Fatalf("expected DefaultDueDay=10, got %d", cfg.DefaultDueDay)
		}
	})

	t.Run("uses explicit zero override across charge build and allocation without falling back to tenant default", func(t *testing.T) {
		repo := &stubAdminFeeConfigRepo{}
		chargeRepo := &idempotentRentalChargeRepo{existing: map[string]bool{}}
		svc := NewRentalChargeConfigService(repo, chargeRepo, nil)
		svc.SetTenantSettings(settingsSvc)
		override := 0.0

		cfg, err := svc.CreateConfigOnlyWithAdminFee(ctx, "c-2", "tenant-1", "tp-1", "o-1", "p-1", start, end, first, rental_charge_config.SameMonthProRata, 10, 320000, &override)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if cfg.AdminFeePercent != 0 || !cfg.AdminFeeConfigured {
			t.Fatalf("expected AdminFeePercent=0 configured=true, got %.2f (%v)", cfg.AdminFeePercent, cfg.AdminFeeConfigured)
		}

		charges, err := svc.buildCharges(ctx, cfg)
		if err != nil {
			t.Fatalf("buildCharges error: %v", err)
		}
		if len(charges) == 0 {
			t.Fatal("expected generated charges")
		}
		for _, item := range charges[0].LineItems {
			if item.SourceID == "admin_fee" {
				t.Fatalf("expected no admin_fee line item for explicit 0%% contract, got %+v", item)
			}
		}

		allocator := NewEconomicAllocationService(settingsSvc).WithRentalConfigLookup(repo)
		_, allocations, err := allocator.BuildPaymentAllocations(ctx, charges[0], "pay-zero", charges[0].TotalAmount.Cents())
		if err != nil {
			t.Fatalf("BuildPaymentAllocations error: %v", err)
		}
		for _, alloc := range allocations {
			if alloc.Purpose == charge.AllocationPurposeAdminFee {
				t.Fatalf("expected no admin fee allocation for explicit 0%% contract, got %+v", alloc)
			}
		}

		nextFee := 8.5
		updated, err := svc.UpdateSchedule(ctx, "tenant-1", cfg.ID, RentalScheduleUpdate{
			FirstChargeDate: first,
			DefaultDueDay:   10,
			AdminFeePercent: &nextFee,
		})
		if err != nil {
			t.Fatalf("UpdateSchedule error: %v", err)
		}
		if updated.AdminFeePercent != 8.5 || !updated.AdminFeeConfigured {
			t.Fatalf("expected updated AdminFeePercent=8.5 configured=true, got %.2f (%v)", updated.AdminFeePercent, updated.AdminFeeConfigured)
		}
	})

	t.Run("transfer hook honors explicit zero contract admin fee instead of tenant default", func(t *testing.T) {
		repo := &stubAdminFeeConfigRepo{}
		svc := NewRentalChargeConfigService(repo, &idempotentRentalChargeRepo{existing: map[string]bool{}}, nil)
		svc.SetTenantSettings(settingsSvc)
		zero := 0.0
		cfg, err := svc.CreateConfigOnlyWithAdminFee(ctx, "c-zero-tr", "tenant-1", "tp-1", "o-1", "p-1", start, end, first, rental_charge_config.SameMonthProRata, 10, 320000, &zero)
		if err != nil {
			t.Fatalf("CreateConfigOnlyWithAdminFee error: %v", err)
		}

		transferRepo := &chargeIdentityTransferRepo{}
		hook := NewTransferChargeHook(NewTransferService(transferRepo), settingsSvc).WithRentalConfigLookup(repo)
		c, err := charge.New(cfg.ContractID, "tp-1", "o-1", "p-1", "tenant-1", charge.TypeRent, "Aluguel", "2027-02", 3200, first)
		if err != nil {
			t.Fatalf("charge.New error: %v", err)
		}
		paid := valueobjects.NewMoney(320000)
		c.Status = charge.StatusPaid
		c.PaidAmount = &paid
		if err := hook.EnsureMonthlyForChargePaid(ctx, c); err != nil {
			t.Fatalf("EnsureMonthlyForChargePaid error: %v", err)
		}
		if len(transferRepo.items) != 1 {
			t.Fatalf("expected 1 owner transfer, got %d", len(transferRepo.items))
		}
		created := transferRepo.items[0]
		if created.AdminFeePercent != 0 || created.AdminFeeAmount != 0 || created.NetAmount != 3200 {
			t.Fatalf("expected 0%% admin fee transfer, got pct=%.2f fee=%.2f net=%.2f",
				created.AdminFeePercent, created.AdminFeeAmount, created.NetAmount)
		}
	})

	t.Run("rejects out-of-range and NaN admin_fee_percent", func(t *testing.T) {
		repo := &stubAdminFeeConfigRepo{}
		svc := NewRentalChargeConfigService(repo, nil, nil)
		svc.SetTenantSettings(settingsSvc)

		for _, invalid := range []float64{-1, 105, math.NaN()} {
			v := invalid
			_, err := svc.CreateConfigOnlyWithAdminFee(ctx, "c-3", "tenant-1", "tp-1", "o-1", "p-1", start, end, first, rental_charge_config.SameMonthProRata, 10, 320000, &v)
			if !errors.Is(err, ErrInvalidRentalScheduleUpdate) {
				t.Fatalf("for %.2f expected ErrInvalidRentalScheduleUpdate, got %v", invalid, err)
			}
		}
	})
}
