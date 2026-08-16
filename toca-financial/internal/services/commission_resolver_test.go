package services

import (
	"testing"

	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

func TestResolveCommissionPlanSeparatesAgencyRetentionFromPayables(t *testing.T) {
	plan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:      "SALE",
		DealValue:     100_000,
		CommissionPct: 6,
		BrokerParticipations: []contracts.BrokerParticipation{
			{BrokerID: "broker-captador", Role: "captador", Percentage: 30},
			{BrokerID: "broker-fechamento", Role: "fechamento", Percentage: 50},
			{Role: "imobiliaria", Percentage: 20},
		},
	})
	if err != nil {
		t.Fatalf("ResolveCommissionPlan() error = %v", err)
	}
	if len(plan.Shares) != 2 {
		t.Fatalf("payable shares = %d, want 2", len(plan.Shares))
	}
	if plan.RetainedPercentage != 20 || plan.RetainedAmountCents != 120_000 {
		t.Fatalf("retention = %.2f%% / %d, want 20%% / 120000", plan.RetainedPercentage, plan.RetainedAmountCents)
	}
}

func TestResolveCommissionPlanRejectsOverallocatedAndDuplicateParticipants(t *testing.T) {
	tests := []struct {
		name           string
		participations []contracts.BrokerParticipation
	}{
		{
			name: "overallocated",
			participations: []contracts.BrokerParticipation{
				{BrokerID: "broker-1", Role: "captador", Percentage: 60},
				{BrokerID: "broker-2", Role: "fechamento", Percentage: 60},
			},
		},
		{
			name: "duplicate broker role",
			participations: []contracts.BrokerParticipation{
				{BrokerID: "broker-1", Role: "captador", Percentage: 50},
				{BrokerID: "broker-1", Role: "captador", Percentage: 50},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := ResolveCommissionPlan(CommissionPlanInput{
				DealType:             "SALE",
				DealValue:            100_000,
				CommissionPct:        6,
				BrokerParticipations: tt.participations,
			})
			if err == nil {
				t.Fatal("ResolveCommissionPlan() expected validation error")
			}
		})
	}
}

func TestResolveCommissionPlanUsesRulesAndRequiresClosedDistribution(t *testing.T) {
	plan, err := ResolveCommissionPlan(CommissionPlanInput{
		DealType:      "SALE",
		DealValue:     2_000,
		CommissionPct: 7.5,
		Rules: []commission.Rule{
			{Role: commission.RoleCaptador, DefaultPercentage: 40},
			{Role: commission.RoleImobiliaria, DefaultPercentage: 60},
		},
		BrokerParticipations: []contracts.BrokerParticipation{
			{BrokerID: "broker-1", Role: "captador"},
			{Role: "imobiliaria"},
		},
	})
	if err != nil {
		t.Fatalf("ResolveCommissionPlan() error = %v", err)
	}
	if len(plan.Shares) != 1 || plan.Shares[0].AmountCents != 6000 {
		t.Fatalf("broker share = %+v, want one share of 6000 cents", plan.Shares)
	}
	if plan.RetainedAmountCents != 9000 {
		t.Fatalf("retained amount = %d, want 9000", plan.RetainedAmountCents)
	}
}
