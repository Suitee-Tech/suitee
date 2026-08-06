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
	if plan.RetainedPercentage != 20 || plan.RetainedAmount != 1_200 {
		t.Fatalf("retention = %.2f%% / %.2f, want 20%% / 1200", plan.RetainedPercentage, plan.RetainedAmount)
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
	if len(plan.Shares) != 1 || plan.Shares[0].Amount != 60 {
		t.Fatalf("broker share = %+v, want one share of 60", plan.Shares)
	}
	if plan.RetainedAmount != 90 {
		t.Fatalf("retained amount = %.2f, want 90", plan.RetainedAmount)
	}
}
