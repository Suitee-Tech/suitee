package tenantsettings

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

const (
	AnalysisPolicySchemaVersion = 1
	AnalysisRequirementRequired = "required"
	AnalysisRequirementOptional = "optional"
)

var (
	ValidAnalysisDealTypes = []string{"SALE", "RENT"}
	ValidAnalysisCriteria  = []string{"score", "cnd", "legal_opinion", "income"}
	ValidAnalysisRoles     = []string{
		"buyer",
		"owner",
		"tenant",
		"guarantor",
		"spouse",
		"attorney",
		"legal_representative",
		"guardian",
		"curator",
	}
)

type AnalysisCriterionRules map[string]string
type AnalysisRoleRules map[string]AnalysisCriterionRules
type AnalysisPolicyRules map[string]AnalysisRoleRules

// AnalysisPolicy is the versioned tenant contract consumed by toca-deal and toka
// to govern which due-diligence criteria are required vs. optional per deal type
// and party role, plus whether spouses inherit the linked principal's rules.
type AnalysisPolicy struct {
	SchemaVersion           int                 `json:"schema_version"`
	Revision                int64               `json:"revision"`
	SpouseInheritsPrincipal bool                `json:"spouse_inherits_principal"`
	SpouseInheritsByDealType map[string]bool    `json:"spouse_inherits_by_deal_type,omitempty"`
	Rules                   AnalysisPolicyRules `json:"rules"`
	UpdatedAt               time.Time           `json:"updated_at"`
	UpdatedBy               string              `json:"updated_by,omitempty"`
	Source                  string              `json:"source"`
}

func DefaultAnalysisPolicy() AnalysisPolicy {
	return AnalysisPolicy{
		SchemaVersion:           AnalysisPolicySchemaVersion,
		Revision:                0,
		SpouseInheritsPrincipal: true,
		SpouseInheritsByDealType: map[string]bool{
			"SALE": true,
			"RENT": true,
		},
		Rules: AnalysisPolicyRules{
			"SALE": {
				"buyer": {
					"score":         AnalysisRequirementOptional,
					"cnd":           AnalysisRequirementOptional,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementOptional,
				},
				"owner": {
					"score":         AnalysisRequirementOptional,
					"cnd":           AnalysisRequirementRequired,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementOptional,
				},
				"guarantor": {
					"score":         AnalysisRequirementOptional,
					"cnd":           AnalysisRequirementOptional,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementOptional,
				},
			},
			"RENT": {
				"tenant": {
					"score":         AnalysisRequirementRequired,
					"cnd":           AnalysisRequirementOptional,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementRequired,
				},
				"guarantor": {
					"score":         AnalysisRequirementRequired,
					"cnd":           AnalysisRequirementOptional,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementRequired,
				},
				"owner": {
					"score":         AnalysisRequirementOptional,
					"cnd":           AnalysisRequirementOptional,
					"legal_opinion": AnalysisRequirementRequired,
					"income":        AnalysisRequirementOptional,
				},
			},
		},
		Source: "platform_default",
	}
}

func containsString(list []string, target string) bool {
	for _, item := range list {
		if item == target {
			return true
		}
	}
	return false
}

// Validate checks schema version, revision, and every key/value in Rules.
func (p AnalysisPolicy) Validate() error {
	if p.SchemaVersion != AnalysisPolicySchemaVersion {
		return fmt.Errorf("unsupported analysis policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return errors.New("analysis policy revision cannot be negative")
	}
	for dealType := range p.SpouseInheritsByDealType {
		dt := strings.ToUpper(strings.TrimSpace(dealType))
		if !containsString(ValidAnalysisDealTypes, dt) {
			return fmt.Errorf("unsupported analysis policy deal_type %q in spouse_inherits_by_deal_type", dealType)
		}
	}
	for dealType, roleMap := range p.Rules {
		dt := strings.ToUpper(strings.TrimSpace(dealType))
		if !containsString(ValidAnalysisDealTypes, dt) {
			return fmt.Errorf("unsupported analysis policy deal_type %q", dealType)
		}
		for role, criteriaMap := range roleMap {
			r := strings.ToLower(strings.TrimSpace(role))
			if !containsString(ValidAnalysisRoles, r) {
				return fmt.Errorf("unsupported analysis policy role %q", role)
			}
			for criterion, req := range criteriaMap {
				c := strings.ToLower(strings.TrimSpace(criterion))
				if !containsString(ValidAnalysisCriteria, c) {
					return fmt.Errorf("unsupported analysis policy criterion %q", criterion)
				}
				val := strings.ToLower(strings.TrimSpace(req))
				if val != AnalysisRequirementRequired && val != AnalysisRequirementOptional {
					return fmt.Errorf("unsupported analysis policy requirement %q for %s.%s.%s", req, dt, r, c)
				}
			}
		}
	}
	return nil
}

// Normalize merges caller-provided rules over the platform defaults so the
// persisted policy always carries canonical uppercase deal types, lowercase
// roles/criteria, and complete matrices for the core roles.
func NormalizeAnalysisPolicyRules(input AnalysisPolicyRules) (AnalysisPolicyRules, error) {
	defaults := DefaultAnalysisPolicy().Rules
	normalized := CloneAnalysisPolicyRules(defaults)
	for rawDealType, roleMap := range input {
		dt := strings.ToUpper(strings.TrimSpace(rawDealType))
		if !containsString(ValidAnalysisDealTypes, dt) {
			return nil, fmt.Errorf("unsupported analysis policy deal_type %q", rawDealType)
		}
		if normalized[dt] == nil {
			normalized[dt] = AnalysisRoleRules{}
		}
		for rawRole, criteriaMap := range roleMap {
			role := strings.ToLower(strings.TrimSpace(rawRole))
			if !containsString(ValidAnalysisRoles, role) {
				return nil, fmt.Errorf("unsupported analysis policy role %q", rawRole)
			}
			if normalized[dt][role] == nil {
				normalized[dt][role] = AnalysisCriterionRules{}
				for _, c := range ValidAnalysisCriteria {
					normalized[dt][role][c] = AnalysisRequirementOptional
				}
			}
			for rawCriterion, rawReq := range criteriaMap {
				crit := strings.ToLower(strings.TrimSpace(rawCriterion))
				if !containsString(ValidAnalysisCriteria, crit) {
					return nil, fmt.Errorf("unsupported analysis policy criterion %q", rawCriterion)
				}
				req := strings.ToLower(strings.TrimSpace(rawReq))
				if req != AnalysisRequirementRequired && req != AnalysisRequirementOptional {
					return nil, fmt.Errorf("unsupported analysis policy requirement %q for %s.%s.%s", rawReq, dt, role, crit)
				}
				normalized[dt][role][crit] = req
			}
		}
	}
	return normalized, nil
}

// NormalizeAnalysisScopeRules validates and normalizes role rules strictly for
// a single deal type ("SALE" or "RENT"), preserving defaults for omitted core roles.
func NormalizeAnalysisScopeRules(dealType string, input AnalysisRoleRules) (AnalysisRoleRules, error) {
	dt := strings.ToUpper(strings.TrimSpace(dealType))
	if !containsString(ValidAnalysisDealTypes, dt) {
		return nil, fmt.Errorf("unsupported analysis policy deal_type %q", dealType)
	}
	merged, err := NormalizeAnalysisPolicyRules(AnalysisPolicyRules{dt: input})
	if err != nil {
		return nil, err
	}
	return merged[dt], nil
}

func CloneAnalysisPolicyRules(src AnalysisPolicyRules) AnalysisPolicyRules {
	if src == nil {
		return nil
	}
	out := make(AnalysisPolicyRules, len(src))
	for dt, roles := range src {
		roleCopy := make(AnalysisRoleRules, len(roles))
		for role, criteria := range roles {
			critCopy := make(AnalysisCriterionRules, len(criteria))
			for crit, val := range criteria {
				critCopy[crit] = val
			}
			roleCopy[role] = critCopy
		}
		out[dt] = roleCopy
	}
	return out
}
