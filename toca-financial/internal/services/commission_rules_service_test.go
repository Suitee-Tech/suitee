package services

import (
	"context"
	"strings"
	"testing"

	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
)

type memoryCommissionRulesRepository struct {
	rules       []commission.Rule
	upsertCalls int
}

func (r *memoryCommissionRulesRepository) List(_ context.Context, _ string) ([]commission.Rule, error) {
	return append([]commission.Rule(nil), r.rules...), nil
}

func (r *memoryCommissionRulesRepository) Upsert(_ context.Context, _ string, rules []commission.Rule) error {
	r.rules = append([]commission.Rule(nil), rules...)
	r.upsertCalls++
	return nil
}

func TestCommissionRulesServiceUpdateNormalizesPartialReplaceAll(t *testing.T) {
	repo := &memoryCommissionRulesRepository{}
	service := NewCommissionRulesService(repo)

	got, err := service.Update(context.Background(), "tenant-1", []commission.Rule{
		{Role: commission.RoleCaptador, DefaultPercentage: 100},
	})
	if err != nil {
		t.Fatalf("Update() error = %v", err)
	}

	if len(repo.rules) != len(knownCommissionRoles) {
		t.Fatalf("persisted %d roles, want %d", len(repo.rules), len(knownCommissionRoles))
	}
	if len(got) != len(knownCommissionRoles) {
		t.Fatalf("returned %d roles, want %d", len(got), len(knownCommissionRoles))
	}

	percentages := commissionRulePercentages(got)
	if percentages[commission.RoleCaptador] != 100 {
		t.Fatalf("captador = %v, want 100", percentages[commission.RoleCaptador])
	}
	for _, role := range knownCommissionRoles {
		if role == commission.RoleCaptador {
			continue
		}
		if percentages[role] != 0 {
			t.Errorf("%s = %v, want explicit zero", role, percentages[role])
		}
	}
}

func TestCommissionRulesServiceUpdateCalculatesAgencyRemainder(t *testing.T) {
	repo := &memoryCommissionRulesRepository{}
	service := NewCommissionRulesService(repo)

	got, err := service.Update(context.Background(), "tenant-1", []commission.Rule{
		{Role: commission.RoleCaptador, DefaultPercentage: 30},
		{Role: commission.RoleFechamento, DefaultPercentage: 50},
		// O valor enviado para imobiliaria nunca e fonte de verdade.
		{Role: commission.RoleImobiliaria, DefaultPercentage: 5},
	})
	if err != nil {
		t.Fatalf("Update() error = %v", err)
	}

	percentages := commissionRulePercentages(got)
	if percentages[commission.RoleImobiliaria] != 20 {
		t.Fatalf("imobiliaria = %v, want calculated remainder 20", percentages[commission.RoleImobiliaria])
	}
	if sum := sumCommissionRulePercentages(got); sum != 100 {
		t.Fatalf("sum = %v, want 100", sum)
	}
}

func TestCommissionRulesServiceUpdatePreservesZeroDistribution(t *testing.T) {
	repo := &memoryCommissionRulesRepository{}
	service := NewCommissionRulesService(repo)

	got, err := service.Update(context.Background(), "tenant-1", nil)
	if err != nil {
		t.Fatalf("Update() error = %v", err)
	}

	if sum := sumCommissionRulePercentages(got); sum != 0 {
		t.Fatalf("sum = %v, want consolidated zero distribution", sum)
	}
}

func TestCommissionRulesServiceUpdateRejectsDuplicateRole(t *testing.T) {
	repo := &memoryCommissionRulesRepository{}
	service := NewCommissionRulesService(repo)

	_, err := service.Update(context.Background(), "tenant-1", []commission.Rule{
		{Role: commission.RoleCaptador, DefaultPercentage: 30},
		{Role: commission.RoleCaptador, DefaultPercentage: 40},
	})
	if err == nil || !strings.Contains(err.Error(), "duplicate commission role") {
		t.Fatalf("Update() error = %v, want duplicate role validation", err)
	}
	if repo.upsertCalls != 0 {
		t.Fatalf("Upsert() calls = %d, want 0", repo.upsertCalls)
	}
}

func TestCommissionRulesServiceUpdateRejectsNonAgencySumOverOneHundred(t *testing.T) {
	repo := &memoryCommissionRulesRepository{}
	service := NewCommissionRulesService(repo)

	_, err := service.Update(context.Background(), "tenant-1", []commission.Rule{
		{Role: commission.RoleCaptador, DefaultPercentage: 60},
		{Role: commission.RoleFechamento, DefaultPercentage: 50},
	})
	if err == nil || !strings.Contains(err.Error(), "cannot exceed 100") {
		t.Fatalf("Update() error = %v, want sum validation", err)
	}
	if repo.upsertCalls != 0 {
		t.Fatalf("Upsert() calls = %d, want 0", repo.upsertCalls)
	}
}

func commissionRulePercentages(rules []commission.Rule) map[commission.Role]float64 {
	got := make(map[commission.Role]float64, len(rules))
	for _, rule := range rules {
		got[rule.Role] = rule.DefaultPercentage
	}
	return got
}

func sumCommissionRulePercentages(rules []commission.Rule) float64 {
	var sum float64
	for _, rule := range rules {
		sum += rule.DefaultPercentage
	}
	return sum
}
