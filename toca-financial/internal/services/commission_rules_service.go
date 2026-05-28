package services

import (
	"context"
	"errors"
	"math"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
)

// CommissionRulesService combina o repo (overrides por tenant) com o
// fallback de commission.DefaultPercentages. Consumido por:
//   - commission_rules_handler (GET/PUT /commission-rules)
//   - event_handler.ResolveBrokerCommissionShares (substitui o
//     PercentageFor(nil, ...) hardcoded — fecha o TODO #420).
type CommissionRulesService struct {
	repo repository.TenantCommissionRulesRepository
}

func NewCommissionRulesService(repo repository.TenantCommissionRulesRepository) *CommissionRulesService {
	return &CommissionRulesService{repo: repo}
}

// Get devolve todas as regras conhecidas para o tenant: os overrides
// gravados + entradas default para roles que não foram customizadas.
// Sempre devolve as 4 roles (captador, co_captador, visitador, fechamento)
// para a UI mostrar a tabela completa sem case-by-case.
func (s *CommissionRulesService) Get(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	overrides, err := s.repo.List(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	// Index by role para detectar quais defaults precisam ser injetados.
	have := make(map[commission.Role]bool, len(overrides))
	for _, r := range overrides {
		have[r.Role] = true
	}
	out := append([]commission.Rule(nil), overrides...)
	for role, pct := range commission.DefaultPercentages {
		if !have[role] {
			out = append(out, commission.Rule{
				TenantID:          tenantID,
				Role:              role,
				DefaultPercentage: pct,
			})
		}
	}
	return out, nil
}

// Update grava o conjunto novo de regras como replace-all. Valida cada
// entrada e exige que a soma das roles "ativas" (>0) seja <= 100. Não
// força = 100 estrito porque setups que usam só captador+fechamento (50+50)
// e zeram visitador/co_captador são legítimos — a soma 100 vale para roles
// que efetivamente participam.
func (s *CommissionRulesService) Update(ctx context.Context, tenantID string, rules []commission.Rule) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}

	cleaned := make([]commission.Rule, 0, len(rules))
	var activeSum float64
	for i := range rules {
		r := rules[i]
		r.TenantID = tenantID
		if err := r.Validate(); err != nil {
			return nil, err
		}
		if r.DefaultPercentage > 0 {
			activeSum += r.DefaultPercentage
		}
		cleaned = append(cleaned, r)
	}
	if activeSum > 100.0+1e-6 {
		return nil, errors.New("sum of active percentages cannot exceed 100")
	}

	before, _ := s.repo.List(ctx, tenantID)
	if err := s.repo.Upsert(ctx, tenantID, cleaned); err != nil {
		return nil, err
	}
	audit.Record(ctx, audit.Entry{
		Action:     "update",
		EntityType: "TenantCommissionRules",
		EntityID:   tenantID,
		Before:     map[string]any{"rules": ruleMap(before)},
		After:      map[string]any{"rules": ruleMap(cleaned)},
	})
	return s.Get(ctx, tenantID)
}

// PercentageFor é o helper que o event_handler consome no caminho crítico
// do contract.signed. Reusa commission.PercentageFor (já lida com fallback
// para DefaultPercentages quando rules está vazio). Encapsula a leitura
// do repo + a lógica de fallback num único call.
func (s *CommissionRulesService) PercentageFor(ctx context.Context, tenantID string, role commission.Role) (float64, error) {
	rules, err := s.repo.List(ctx, tenantID)
	if err != nil {
		return 0, err
	}
	return commission.PercentageFor(rules, role), nil
}

func ruleMap(rules []commission.Rule) map[string]float64 {
	m := make(map[string]float64, len(rules))
	for _, r := range rules {
		// Trunca a 4 casas para evitar ruído de comparação em audit.
		m[string(r.Role)] = math.Round(r.DefaultPercentage*10000) / 10000
	}
	return m
}
