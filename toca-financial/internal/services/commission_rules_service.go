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

// Get devolve todas as regras conhecidas de VENDA (SALE) para o tenant: os
// overrides gravados + entradas default para roles que ainda não foram
// persistidas. Mantido para compatibilidade com chamadores existentes.
func (s *CommissionRulesService) Get(ctx context.Context, tenantID string) ([]commission.Rule, error) {
	return s.GetForDealType(ctx, tenantID, commission.DealTypeSale)
}

// GetForDealType devolve todas as regras conhecidas para o tipo de negócio
// informado (SALE ou RENT). Para RENT não configurado explicitamente, retorna
// DefaultRentPercentages (100% fechamento, demais 0%).
func (s *CommissionRulesService) GetForDealType(ctx context.Context, tenantID, dealType string) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	normalized := commission.NormalizeDealType(dealType)
	var overrides []commission.Rule
	var err error
	if dtRepo, ok := s.repo.(repository.DealTypeCommissionRulesRepository); ok {
		overrides, err = dtRepo.ListForDealType(ctx, tenantID, normalized)
	} else if normalized == commission.DealTypeSale {
		overrides, err = s.repo.List(ctx, tenantID)
	}
	if err != nil {
		return nil, err
	}
	defaults := commission.DefaultPercentagesForDealType(normalized)
	byRole := make(map[commission.Role]commission.Rule, len(overrides))
	for _, r := range overrides {
		byRole[r.Role] = r
	}
	out := make([]commission.Rule, 0, len(knownCommissionRoles))
	for _, role := range knownCommissionRoles {
		if rule, ok := byRole[role]; ok {
			rule.DealType = normalized
			out = append(out, rule)
			continue
		}
		out = append(out, commission.Rule{
			TenantID:          tenantID,
			DealType:          normalized,
			Role:              role,
			DefaultPercentage: defaults[role],
		})
	}
	return out, nil
}

// Update grava o conjunto novo de regras SALE como replace-all normalizado.
func (s *CommissionRulesService) Update(ctx context.Context, tenantID string, rules []commission.Rule) ([]commission.Rule, error) {
	return s.UpdateForDealType(ctx, tenantID, commission.DealTypeSale, rules)
}

// UpdateForDealType grava o conjunto novo de regras para SALE ou RENT como
// replace-all normalizado, sem sobrescrever o outro tipo de negócio.
//
// FIN-COM-02: a distribuição efetiva deve somar exatamente 100% e a
// imobiliária deve ser explícita. Uma role omitida é persistida com zero
// explícito; assim, zero ≠ ausente e Get não volta a injetar o default.
func (s *CommissionRulesService) UpdateForDealType(ctx context.Context, tenantID, dealType string, rules []commission.Rule) ([]commission.Rule, error) {
	if tenantID == "" {
		return nil, errors.New("tenant_id is required")
	}
	normalized := commission.NormalizeDealType(dealType)

	byRole := make(map[commission.Role]commission.Rule, len(knownCommissionRoles))
	seen := make(map[commission.Role]struct{}, len(rules))
	var totalPct float64
	hasNonAgency := false

	for i := range rules {
		r := rules[i]
		r.TenantID = tenantID
		r.DealType = normalized
		if err := r.Validate(); err != nil {
			return nil, err
		}
		if _, duplicate := seen[r.Role]; duplicate {
			return nil, fmt.Errorf("duplicate commission role: %s", r.Role)
		}
		seen[r.Role] = struct{}{}
		byRole[r.Role] = r
		totalPct += r.DefaultPercentage
		if r.Role != commission.RoleImobiliaria {
			hasNonAgency = true
		}
	}

	// FIN-COM-02: distribuição deve fechar em 100%. Imobiliária é
	// explícita — se há outras roles, a imobiliária também precisa
	// estar no payload com o percentual que fecha a conta.
	if hasNonAgency {
		if _, hasAgency := seen[commission.RoleImobiliaria]; !hasAgency {
			return nil, fmt.Errorf("imobiliaria role is required when other commission roles are configured — provide an explicit percentage that sums to 100%%")
		}
		if math.Abs(totalPct-100) > 1e-6 {
			return nil, fmt.Errorf("commission distribution must sum to 100%%: got %.2f%%", totalPct)
		}
	}

	cleaned := make([]commission.Rule, 0, len(knownCommissionRoles))
	for _, role := range knownCommissionRoles {
		rule, ok := byRole[role]
		if !ok {
			rule = commission.Rule{TenantID: tenantID, DealType: normalized, Role: role, DefaultPercentage: 0}
		}
		cleaned = append(cleaned, rule)
	}

	var before []commission.Rule
	if dtRepo, ok := s.repo.(repository.DealTypeCommissionRulesRepository); ok {
		before, _ = dtRepo.ListForDealType(ctx, tenantID, normalized)
		if err := dtRepo.UpsertForDealType(ctx, tenantID, normalized, cleaned); err != nil {
			return nil, err
		}
	} else {
		if normalized == commission.DealTypeRent {
			return nil, errors.New("repository does not support per-deal-type commission rules")
		}
		before, _ = s.repo.List(ctx, tenantID)
		if err := s.repo.Upsert(ctx, tenantID, cleaned); err != nil {
			return nil, err
		}
	}
	audit.Record(ctx, audit.Entry{
		Action:     "update",
		EntityType: "TenantCommissionRules",
		EntityID:   tenantID,
		Before:     map[string]any{"deal_type": normalized, "rules": ruleMap(before)},
		After:      map[string]any{"deal_type": normalized, "rules": ruleMap(cleaned)},
	})
	return s.GetForDealType(ctx, tenantID, normalized)
}

// PercentageFor devolve o percentual para `role` nas regras SALE.
func (s *CommissionRulesService) PercentageFor(ctx context.Context, tenantID string, role commission.Role) (float64, error) {
	return s.PercentageForDealType(ctx, tenantID, commission.DealTypeSale, role)
}

// PercentageForDealType devolve o percentual para `role` no tipo de negócio
// informado (SALE ou RENT), com fallback no default correspondente.
func (s *CommissionRulesService) PercentageForDealType(ctx context.Context, tenantID, dealType string, role commission.Role) (float64, error) {
	normalized := commission.NormalizeDealType(dealType)
	var rules []commission.Rule
	var err error
	if dtRepo, ok := s.repo.(repository.DealTypeCommissionRulesRepository); ok {
		rules, err = dtRepo.ListForDealType(ctx, tenantID, normalized)
	} else if normalized == commission.DealTypeSale {
		rules, err = s.repo.List(ctx, tenantID)
	}
	if err != nil {
		return 0, err
	}
	return commission.PercentageForDealType(rules, normalized, role), nil
}

func ruleMap(rules []commission.Rule) map[string]float64 {
	m := make(map[string]float64, len(rules))
	for _, r := range rules {
		// Trunca a 4 casas para evitar ruído de comparação em audit.
		m[string(r.Role)] = math.Round(r.DefaultPercentage*10000) / 10000
	}
	return m
}
