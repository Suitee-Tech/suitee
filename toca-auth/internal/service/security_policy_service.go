package service

import (
	"context"
	"errors"
	"strings"

	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca/pkg/audit"
)

// SecurityPolicyRepository persiste a política de 2FA do tenant em tenant_settings.
type SecurityPolicyRepository interface {
	GetSecurityPolicy(ctx context.Context, tenantID string) (tenantsettings.SecurityPolicy, bool, error)
	UpsertSecurityPolicy(ctx context.Context, tenantID string, require2FA bool, updatedBy string) (tenantsettings.SecurityPolicy, error)
}

type SecurityPolicyService struct {
	repo SecurityPolicyRepository
}

type UpdateSecurityPolicyInput struct {
	Require2FA bool
	UpdatedBy  string
}

func NewSecurityPolicyService(repo SecurityPolicyRepository) *SecurityPolicyService {
	return &SecurityPolicyService{repo: repo}
}

func (s *SecurityPolicyService) Get(ctx context.Context, tenantID string) (tenantsettings.SecurityPolicy, error) {
	if s == nil || s.repo == nil {
		return tenantsettings.DefaultSecurityPolicy(), nil
	}
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return tenantsettings.SecurityPolicy{}, errors.New("tenant_id is required")
	}
	policy, found, err := s.repo.GetSecurityPolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.SecurityPolicy{}, err
	}
	if !found {
		return tenantsettings.DefaultSecurityPolicy(), nil
	}
	return policy, nil
}

func (s *SecurityPolicyService) Update(ctx context.Context, tenantID string, input UpdateSecurityPolicyInput) (tenantsettings.SecurityPolicy, error) {
	tenantID = strings.TrimSpace(tenantID)
	if tenantID == "" {
		return tenantsettings.SecurityPolicy{}, errors.New("tenant_id is required")
	}

	before, found, err := s.repo.GetSecurityPolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.SecurityPolicy{}, err
	}
	if !found {
		before = tenantsettings.DefaultSecurityPolicy()
	}

	after, err := s.repo.UpsertSecurityPolicy(ctx, tenantID, input.Require2FA, strings.TrimSpace(input.UpdatedBy))
	if err != nil {
		return tenantsettings.SecurityPolicy{}, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "tenant.security_policy_updated",
		EntityType: "TenantSettings",
		EntityID:   tenantID,
		Before: map[string]any{
			"require_2fa": before.Require2FA,
			"revision":    before.Revision,
		},
		After: map[string]any{
			"require_2fa": after.Require2FA,
			"revision":    after.Revision,
		},
		Metadata: map[string]any{
			"schema_version": after.SchemaVersion,
			"source":         after.Source,
		},
	})

	return after, nil
}
