package services

import (
	"context"
	"errors"
	"fmt"
	"math"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
)

// CommissionRulesService combina o repo (overrides por tenant) com o
// fallback de commission.DefaultPercentages. Consumido por:
//   - commission_rules_handler (GET/PUT /commission-rules)
//   - ResolveCommissionPlan (substitui o
//     PercentageFor(nil, ...) hardcoded — fecha o TODO #420).
type CommissionRulesService struct {
	repo repository.TenantCommissionRulesRepository
}

var knownCommissionRoles = []commission.Role{
	commission.RoleCaptador,
	commission.RoleCoCaptador,
	commission.RoleVisitador,
	commission.RoleAtendente,
	commission.RoleFechamento,
	commission.RoleImobiliaria,
}

func NewCommissionRulesService(repo repository.TenantCommissionRulesRepository) *CommissionRulesService {
	return &CommissionRulesService{repo: repo}
}

// Get devolve todas as regras conhecidas para o tenant: os overrides
// gravados + entradas default para roles que ainda não foram persistidas.
// Update sempre grava as seis roles, inclusive zeros, de modo que um
// replace-all parcial nunca reintroduza defaults na leitura seguinte.
func (s *CommissionRulesService) Get(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	overrides, err := s.repo.List(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	byRole := make(map[commission.Role]commission.Rule, len(overrides))
	for _, r := range overrides {
		byRole[r.Role] = r
	}
	out := make([]commission.Rule, 0, len(knownCommissionRoles))
	for _, role := range knownCommissionRoles {
		if rule, ok := byRole[role]; ok {
			out = append(out, rule)
			continue
		}
		out = append(out, commission.Rule{
			TenantID:          tenantID,
			Role:              role,
			DefaultPercentage: commission.DefaultPercentages[role],
		})
	}
	return out, nil
}

// Update grava o conjunto novo de regras como replace-all normalizado.
// Roles omitidas são persistidas com zero; assim, zero é uma escolha explícita
// e Get não volta a injetar o default do pacote. A imobiliária é sempre o
// restante calculado das demais roles quando existe distribuição (>0). Uma
// distribuição totalmente zerada preserva o fallback consolidado, sem shares.
func (s *CommissionRulesService) Update(ctx context.Context, tenantID string, rules []commission.Rule) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}

	byRole := make(map[commission.Role]commission.Rule, len(knownCommissionRoles))
	seen := make(map[commission.Role]struct{}, len(rules))
	var nonAgencySum float64
	for i := range rules {
		r := rules[i]
		r.TenantID = tenantID
		if err := r.Validate(); err != nil {
			return nil, err
		}
		if _, duplicate := seen[r.Role]; duplicate {
			return nil, fmt.Errorf("duplicate commission role: %s", r.Role)
		}
		seen[r.Role] = struct{}{}
		byRole[r.Role] = r
		if r.Role != commission.RoleImobiliaria {
			nonAgencySum += r.DefaultPercentage
		}
	}
	if nonAgencySum > 100.0+1e-6 {
		return nil, errors.New("sum of non-agency percentages cannot exceed 100")
	}

	agencyPercentage := 0.0
	if nonAgencySum > 0 && nonAgencySum < 100 {
		agencyPercentage = 100 - nonAgencySum
	}
	byRole[commission.RoleImobiliaria] = commission.Rule{
		TenantID:          tenantID,
		Role:              commission.RoleImobiliaria,
		DefaultPercentage: agencyPercentage,
	}

	cleaned := make([]commission.Rule, 0, len(knownCommissionRoles))
	for _, role := range knownCommissionRoles {
		rule, ok := byRole[role]
		if !ok {
			rule = commission.Rule{TenantID: tenantID, Role: role}
		}
		cleaned = append(cleaned, rule)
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
