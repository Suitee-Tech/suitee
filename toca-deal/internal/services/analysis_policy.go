package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

// AnalysisPolicyProvider resolves the versioned tenant analysis policy from toca-auth.
// *clients.AuthClient implements it.
type AnalysisPolicyProvider interface {
	GetAnalysisPolicy(ctx context.Context, tenantID string) (clients.AnalysisPolicy, error)
}

func (s *DealService) WithAnalysisPolicyProvider(provider AnalysisPolicyProvider) *DealService {
	s.analysisPolicy = provider
	return s
}

func (s *DealService) resolveAnalysisPolicy(ctx context.Context, tenantID string) deal.AnalysisPolicy {
	if s != nil && s.analysisPolicy != nil {
		policy, err := s.analysisPolicy.GetAnalysisPolicy(ctx, tenantID)
		if err == nil {
			if validationErr := policy.Validate(); validationErr == nil {
				return clientsPolicyToDomain(policy)
			} else {
				log.Printf("WARN: invalid tenant analysis policy; using platform default tenant=%s: %v", tenantID, validationErr)
			}
		} else {
			log.Printf("WARN: analysis policy unavailable; using platform default tenant=%s: %v", tenantID, err)
		}
	}
	return deal.DefaultAnalysisPolicy()
}

func clientsPolicyToDomain(p clients.AnalysisPolicy) deal.AnalysisPolicy {
	rules := make(deal.AnalysisPolicyRules, len(p.Rules))
	for dt, roleMap := range p.Rules {
		dtKey := strings.ToUpper(strings.TrimSpace(dt))
		roleCopy := make(deal.AnalysisRoleRules, len(roleMap))
		for role, critMap := range roleMap {
			roleKey := strings.ToLower(strings.TrimSpace(role))
			critCopy := make(deal.AnalysisCriterionRules, len(critMap))
			for crit, val := range critMap {
				critCopy[strings.ToLower(strings.TrimSpace(crit))] = strings.ToLower(strings.TrimSpace(val))
			}
			roleCopy[roleKey] = critCopy
		}
		rules[dtKey] = roleCopy
	}
	var inheritByType map[string]bool
	if p.SpouseInheritsByDealType != nil {
		inheritByType = make(map[string]bool, len(p.SpouseInheritsByDealType))
		for k, v := range p.SpouseInheritsByDealType {
			inheritByType[strings.ToUpper(strings.TrimSpace(k))] = v
		}
	}
	return deal.AnalysisPolicy{
		SpouseInheritsPrincipal:  p.SpouseInheritsPrincipal,
		SpouseInheritsByDealType: inheritByType,
		Rules:                    rules,
	}
}

// UpdateAnalysisOverrides replaces per-party criterion requirement overrides
// for a single deal and recalculates derived due-diligence statuses for all
// parties (including linked spouses that inherit from an overridden principal).
func (s *DealService) UpdateAnalysisOverrides(
	ctx context.Context,
	tenantID, dealID, brokerID string,
	overrides map[string]map[string]string,
	userID string,
) (*deal.Deal, error) {
	d, err := s.getDealByScope(ctx, tenantID, dealID, brokerID)
	if err != nil {
		return nil, err
	}

	cleaned := make(map[string]map[string]string)
	for rawPartyID, critMap := range overrides {
		partyID := strings.TrimSpace(rawPartyID)
		if partyID == "" || findPartyIndexByID(d.Parties, partyID) == -1 {
			return nil, fmt.Errorf("invalid party_id %q for analysis overrides", rawPartyID)
		}
		if len(critMap) == 0 {
			continue
		}
		partyOut := make(map[string]string)
		for rawCrit, rawReq := range critMap {
			crit := strings.ToLower(strings.TrimSpace(rawCrit))
			if !validDueDiligenceCriteria[crit] {
				return nil, fmt.Errorf("invalid due diligence criterion %q", rawCrit)
			}
			req := strings.ToLower(strings.TrimSpace(rawReq))
			if req == "" || req == "default" || req == "inherit" {
				continue
			}
			if req != deal.AnalysisRequirementRequired && req != deal.AnalysisRequirementOptional {
				return nil, fmt.Errorf("invalid analysis requirement %q", rawReq)
			}
			partyOut[crit] = req
		}
		if len(partyOut) > 0 {
			cleaned[partyID] = partyOut
		}
	}

	if len(cleaned) == 0 {
		d.AnalysisOverrides = nil
	} else {
		d.AnalysisOverrides = cleaned
	}

	policy := s.resolveAnalysisPolicy(ctx, d.TenantID)
	d.RecalculateDueDiligenceStatuses(policy)
	d.DueDiligence = d.AggregatedDueDiligence()
	d.UpdatedAt = time.Now()
	d.AddHistory(d.Status, userID, "Analysis policy overrides updated")
	if err := s.repo.Update(ctx, d); err != nil {
		return nil, err
	}
	return d, nil
}
