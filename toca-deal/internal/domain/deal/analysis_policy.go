package deal

import (
	"regexp"
	"strings"
)

const (
	AnalysisRequirementRequired = "required"
	AnalysisRequirementOptional = "optional"
)

var nonDigitsRegex = regexp.MustCompile(`\D`)

var allAnalysisCriteria = []string{"score", "cnd", "legal_opinion", "income"}

type AnalysisCriterionRules map[string]string
type AnalysisRoleRules map[string]AnalysisCriterionRules
type AnalysisPolicyRules map[string]AnalysisRoleRules

// AnalysisPolicy mirrors the versioned tenant policy from toca-auth so domain
// methods stay pure and easy to test without network dependencies.
type AnalysisPolicy struct {
	SpouseInheritsPrincipal  bool
	SpouseInheritsByDealType map[string]bool
	Rules                    AnalysisPolicyRules
}

func (p AnalysisPolicy) spouseInheritsFor(dealType string) bool {
	if p.SpouseInheritsByDealType != nil {
		if val, ok := p.SpouseInheritsByDealType[dealType]; ok {
			return val
		}
	}
	return p.SpouseInheritsPrincipal
}

func DefaultAnalysisPolicy() AnalysisPolicy {
	return AnalysisPolicy{
		SpouseInheritsPrincipal: true,
		SpouseInheritsByDealType: map[string]bool{
			"SALE": true,
			"RENT": true,
		},
		Rules: AnalysisPolicyRules{
			"SALE": {
				"buyer":     {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
				"owner":     {"score": "optional", "cnd": "required", "legal_opinion": "required", "income": "optional"},
				"guarantor": {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
			},
			"RENT": {
				"tenant":    {"score": "required", "cnd": "optional", "legal_opinion": "required", "income": "required"},
				"guarantor": {"score": "required", "cnd": "optional", "legal_opinion": "required", "income": "required"},
				"owner":     {"score": "optional", "cnd": "optional", "legal_opinion": "required", "income": "optional"},
			},
		},
	}
}

func isCompanyParty(p *Party) bool {
	if p == nil {
		return false
	}
	if p.Kind == PartyKindCompany {
		return true
	}
	return len(nonDigitsRegex.ReplaceAllString(p.Document, "")) == 14
}

func normalizeRequirement(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case AnalysisRequirementRequired:
		return AnalysisRequirementRequired, true
	case AnalysisRequirementOptional:
		return AnalysisRequirementOptional, true
	default:
		return "", false
	}
}

// ResolvePartyCriterionRequirement returns "required" or "optional" for a
// party/criterion using the deterministic precedence:
//  1. explicit deal/party override (AnalysisOverrides[partyID][criterion])
//  2. PJ rule (company parties only default to cnd/legal_opinion)
//  3. spouse inheritance from SpouseOfPartyID when enabled in policy
//  4. tenant policy rule for (dealType, role, criterion)
//  5. platform defaults (auxiliary roles default to optional)
func ResolvePartyCriterionRequirement(d *Deal, p *Party, criterion string, policy AnalysisPolicy) string {
	return resolvePartyCriterionRequirement(d, p, strings.ToLower(strings.TrimSpace(criterion)), policy, map[string]bool{})
}

func resolvePartyCriterionRequirement(d *Deal, p *Party, criterion string, policy AnalysisPolicy, visited map[string]bool) string {
	if d == nil || p == nil || p.Role == PartyRoleWitness {
		return AnalysisRequirementOptional
	}
	if visited[p.ID] {
		return AnalysisRequirementOptional
	}
	visited[p.ID] = true

	// 1. Explicit per-deal/per-party override always wins.
	if d.AnalysisOverrides != nil {
		if partyOverrides, ok := d.AnalysisOverrides[p.ID]; ok {
			if val, valid := normalizeRequirement(partyOverrides[criterion]); valid {
				return val
			}
		}
	}

	// 2. Company (PJ) parties keep score & income optional unless explicitly overridden above.
	if isCompanyParty(p) && (criterion == "score" || criterion == "income") {
		return AnalysisRequirementOptional
	}

	dealType := strings.ToUpper(strings.TrimSpace(string(d.Type)))
	if dealType != "SALE" && dealType != "RENT" {
		dealType = "SALE"
	}

	// 3. Spouse inherits the linked principal's effective requirement (including principal overrides).
	if p.Role == PartyRoleSpouse && policy.spouseInheritsFor(dealType) {
		if principalID := strings.TrimSpace(p.SpouseOfPartyID); principalID != "" {
			if idx := d.findPartyIndexByID(principalID); idx != -1 {
				principal := &d.Parties[idx]
				return resolvePartyCriterionRequirement(d, principal, criterion, policy, visited)
			}
		}
		// Fallback for orphan spouse without spouse_of_party_id.
		if val, ok := lookupRule(policy.Rules, dealType, string(PartyRoleSpouse), criterion); ok {
			return val
		}
		fallbackRole := string(PartyRoleBuyer)
		if dealType == "RENT" {
			fallbackRole = string(PartyRoleTenant)
		}
		if val, ok := lookupRule(policy.Rules, dealType, fallbackRole, criterion); ok {
			return val
		}
		if val, ok := lookupRule(DefaultAnalysisPolicy().Rules, dealType, fallbackRole, criterion); ok {
			return val
		}
		return AnalysisRequirementOptional
	}

	// 4. Tenant policy rule lookup for (dealType, role, criterion).
	if val, ok := lookupRule(policy.Rules, dealType, string(p.Role), criterion); ok {
		return val
	}

	// 5. Fallback to platform default (auxiliary roles stay optional).
	if val, ok := lookupRule(DefaultAnalysisPolicy().Rules, dealType, string(p.Role), criterion); ok {
		return val
	}
	return AnalysisRequirementOptional
}

func lookupRule(rules AnalysisPolicyRules, dealType, role, criterion string) (string, bool) {
	if rules == nil {
		return "", false
	}
	roleMap, ok := rules[dealType]
	if !ok {
		return "", false
	}
	critMap, ok := roleMap[role]
	if !ok {
		return "", false
	}
	return normalizeRequirement(critMap[criterion])
}

func deriveDueDiligenceStatusForParty(d *Deal, p *Party, criteria map[string]DueDiligenceCriterionReview, policy AnalysisPolicy) string {
	pending := false
	for _, key := range allAnalysisCriteria {
		review, hasReview := criteria[key]
		status := ""
		if hasReview {
			status = strings.ToLower(strings.TrimSpace(review.Status))
		}
		// A rejected criterion always rejects the party, even when optional.
		if status == "rejected" {
			return "REJECTED"
		}
		if ResolvePartyCriterionRequirement(d, p, key, policy) == AnalysisRequirementOptional {
			continue
		}
		switch status {
		case "approved", "waived":
			// completo
		default:
			pending = true
		}
	}
	if pending {
		return "PENDING"
	}
	return "APPROVED"
}
