package service

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca/pkg/audit"
)

type AnalysisPolicyRepository interface {
	GetAnalysisPolicy(ctx context.Context, tenantID string) (tenantsettings.AnalysisPolicy, bool, error)
	UpsertAnalysisPolicy(ctx context.Context, tenantID string, spouseInheritsPrincipal bool, rules tenantsettings.AnalysisPolicyRules, updatedBy string) (tenantsettings.AnalysisPolicy, error)
	UpsertAnalysisPolicyScope(ctx context.Context, tenantID string, dealType string, spouseInherits bool, rules tenantsettings.AnalysisRoleRules, updatedBy string) (tenantsettings.AnalysisPolicy, error)
}

type UpdateAnalysisPolicyScopeInput struct {
	DealType                string
	SpouseInheritsPrincipal bool
	Rules                   tenantsettings.AnalysisRoleRules
	UpdatedBy               string
}

type UpdateAnalysisPolicyInput struct {
	SpouseInheritsPrincipal bool
	Rules                   tenantsettings.AnalysisPolicyRules
	UpdatedBy               string
}

type AnalysisPolicyService struct {
	repo AnalysisPolicyRepository
}

func NewAnalysisPolicyService(repo AnalysisPolicyRepository) *AnalysisPolicyService {
	return &AnalysisPolicyService{repo: repo}
}

func (s *AnalysisPolicyService) Get(ctx context.Context, tenantID string) (tenantsettings.AnalysisPolicy, error) {
	if _, err := uuid.Parse(strings.TrimSpace(tenantID)); err != nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("valid tenant_id is required")
	}
	if s == nil || s.repo == nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("analysis policy repository is unavailable")
	}

	policy, found, err := s.repo.GetAnalysisPolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}
	if !found {
		return tenantsettings.DefaultAnalysisPolicy(), nil
	}
	if err := policy.Validate(); err != nil {
		return tenantsettings.AnalysisPolicy{}, fmt.Errorf("invalid tenant analysis policy: %w", err)
	}
	return policy, nil
}

func (s *AnalysisPolicyService) Update(ctx context.Context, tenantID string, input UpdateAnalysisPolicyInput) (tenantsettings.AnalysisPolicy, error) {
	if _, err := uuid.Parse(strings.TrimSpace(tenantID)); err != nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("valid tenant_id is required")
	}
	if s == nil || s.repo == nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("analysis policy repository is unavailable")
	}

	normalizedRules, err := tenantsettings.NormalizeAnalysisPolicyRules(input.Rules)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}

	candidate := tenantsettings.DefaultAnalysisPolicy()
	candidate.SpouseInheritsPrincipal = input.SpouseInheritsPrincipal
	candidate.Rules = normalizedRules
	if err := candidate.Validate(); err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}

	before, found, err := s.repo.GetAnalysisPolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}
	if !found {
		before = tenantsettings.DefaultAnalysisPolicy()
	}

	after, err := s.repo.UpsertAnalysisPolicy(
		ctx,
		tenantID,
		input.SpouseInheritsPrincipal,
		normalizedRules,
		strings.TrimSpace(input.UpdatedBy),
	)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "tenant.analysis_policy_updated",
		EntityType: "TenantSettings",
		EntityID:   tenantID,
		Before:     analysisPolicyAuditSnapshot(before),
		After:      analysisPolicyAuditSnapshot(after),
		Metadata: map[string]any{
			"policy_schema_version": after.SchemaVersion,
			"policy_revision":       after.Revision,
		},
	})

	return after, nil
}

func (s *AnalysisPolicyService) UpdateScope(ctx context.Context, tenantID string, input UpdateAnalysisPolicyScopeInput) (tenantsettings.AnalysisPolicy, error) {
	if _, err := uuid.Parse(strings.TrimSpace(tenantID)); err != nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("valid tenant_id is required")
	}
	if s == nil || s.repo == nil {
		return tenantsettings.AnalysisPolicy{}, errors.New("analysis policy repository is unavailable")
	}

	dt := strings.ToUpper(strings.TrimSpace(input.DealType))
	normalizedScopeRules, err := tenantsettings.NormalizeAnalysisScopeRules(dt, input.Rules)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}

	before, found, err := s.repo.GetAnalysisPolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}
	if !found {
		before = tenantsettings.DefaultAnalysisPolicy()
	}

	after, err := s.repo.UpsertAnalysisPolicyScope(
		ctx,
		tenantID,
		dt,
		input.SpouseInheritsPrincipal,
		normalizedScopeRules,
		strings.TrimSpace(input.UpdatedBy),
	)
	if err != nil {
		return tenantsettings.AnalysisPolicy{}, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "tenant.analysis_policy_updated",
		EntityType: "TenantSettings",
		EntityID:   tenantID,
		Before:     analysisPolicyAuditSnapshot(before),
		After:      analysisPolicyAuditSnapshot(after),
		Metadata: map[string]any{
			"scope":                 dt,
			"policy_schema_version": after.SchemaVersion,
			"policy_revision":       after.Revision,
		},
	})

	return after, nil
}

func analysisPolicyAuditSnapshot(policy tenantsettings.AnalysisPolicy) map[string]any {
	return map[string]any{
		"schema_version":               policy.SchemaVersion,
		"revision":                     policy.Revision,
		"spouse_inherits_principal":    policy.SpouseInheritsPrincipal,
		"spouse_inherits_by_deal_type": policy.SpouseInheritsByDealType,
		"rules":                        policy.Rules,
		"source":                       policy.Source,
	}
}
