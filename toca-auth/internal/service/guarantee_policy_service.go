package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

type GuaranteePolicyRepository interface {
	GetGuaranteePolicy(ctx context.Context, tenantID string) (tenantsettings.GuaranteePolicy, bool, error)
	UpsertGuaranteePolicy(ctx context.Context, tenantID string, policy tenantsettings.GuaranteePolicy, updatedBy string, expectedRevision *int64) (tenantsettings.GuaranteePolicy, error)
}

type GuaranteePolicyService struct {
	repo     GuaranteePolicyRepository
	eventBus events.EventBus
}

func NewGuaranteePolicyService(repo GuaranteePolicyRepository) *GuaranteePolicyService {
	return &GuaranteePolicyService{repo: repo}
}

func (s *GuaranteePolicyService) WithEventBus(eb events.EventBus) *GuaranteePolicyService {
	s.eventBus = eb
	return s
}

func (s *GuaranteePolicyService) Get(ctx context.Context, tenantID string) (tenantsettings.GuaranteePolicy, error) {
	if _, err := uuid.Parse(strings.TrimSpace(tenantID)); err != nil {
		return tenantsettings.GuaranteePolicy{}, errors.New("valid tenant_id is required")
	}
	if s == nil || s.repo == nil {
		return tenantsettings.GuaranteePolicy{}, errors.New("guarantee policy repository is unavailable")
	}

	policy, found, err := s.repo.GetGuaranteePolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.GuaranteePolicy{}, err
	}
	if !found {
		return tenantsettings.DefaultGuaranteePolicy(), nil
	}
	if err := policy.Validate(); err != nil {
		return tenantsettings.GuaranteePolicy{}, fmt.Errorf("invalid tenant guarantee policy: %w", err)
	}
	return policy, nil
}

func (s *GuaranteePolicyService) Update(
	ctx context.Context,
	tenantID string,
	candidate tenantsettings.GuaranteePolicy,
	updatedBy string,
) (tenantsettings.GuaranteePolicy, error) {
	return s.UpdateWithRevision(ctx, tenantID, candidate, updatedBy, nil)
}

func (s *GuaranteePolicyService) UpdateWithRevision(
	ctx context.Context,
	tenantID string,
	candidate tenantsettings.GuaranteePolicy,
	updatedBy string,
	expectedRevision *int64,
) (tenantsettings.GuaranteePolicy, error) {
	if _, err := uuid.Parse(strings.TrimSpace(tenantID)); err != nil {
		return tenantsettings.GuaranteePolicy{}, errors.New("valid tenant_id is required")
	}
	if s == nil || s.repo == nil {
		return tenantsettings.GuaranteePolicy{}, errors.New("guarantee policy repository is unavailable")
	}

	candidate.SchemaVersion = tenantsettings.GuaranteePolicySchemaVersion
	normalized, err := candidate.Normalize()
	if err != nil {
		return tenantsettings.GuaranteePolicy{}, err
	}

	before, found, err := s.repo.GetGuaranteePolicy(ctx, tenantID)
	if err != nil {
		return tenantsettings.GuaranteePolicy{}, err
	}
	if !found {
		before = tenantsettings.DefaultGuaranteePolicy()
	}
	if expectedRevision != nil && before.Revision != *expectedRevision {
		return tenantsettings.GuaranteePolicy{}, tenantsettings.ErrGuaranteePolicyConflict
	}

	after, err := s.repo.UpsertGuaranteePolicy(ctx, tenantID, normalized, strings.TrimSpace(updatedBy), expectedRevision)
	if err != nil {
		return tenantsettings.GuaranteePolicy{}, err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "tenant.guarantee_policy_updated",
		EntityType: "TenantSettings",
		EntityID:   tenantID,
		Before:     guaranteePolicyAuditSnapshot(before),
		After:      guaranteePolicyAuditSnapshot(after),
		Metadata: map[string]any{
			"policy_schema_version": after.SchemaVersion,
			"policy_revision":       after.Revision,
		},
	})
	if s.eventBus != nil {
		updatedAt := after.UpdatedAt
		if updatedAt.IsZero() {
			updatedAt = time.Now().UTC()
		}
		evt := contracts.GuaranteePolicyUpdatedEvent{
			EventIDVal: uuid.NewString(),
			Data: contracts.GuaranteePolicyUpdatedEventPayload{
				TenantID:      tenantID,
				Revision:      after.Revision,
				SchemaVersion: after.SchemaVersion,
				UpdatedAt:     updatedAt.UTC().Format(time.RFC3339),
				UpdatedBy:     strings.TrimSpace(updatedBy),
			},
		}
		if pubErr := s.eventBus.Publish(ctx, evt); pubErr != nil {
			log.Printf("WARN: failed to publish tenant.guarantee_policy_updated tenant=%s: %v", tenantID, pubErr)
		}
	}
	return after, nil
}

func guaranteePolicyAuditSnapshot(p tenantsettings.GuaranteePolicy) map[string]any {
	return map[string]any{
		"schema_version":                    p.SchemaVersion,
		"revision":                          p.Revision,
		"enabled_types":                     p.EnabledTypes,
		"default_income_multiple":           p.DefaultIncomeMultiple,
		"ocr_confidence_threshold":          p.OCRConfidenceThreshold,
		"doc_max_age_days":                  p.DocMaxAgeDays,
		"matricula_max_age_days":            p.MatriculaMaxAgeDays,
		"renewal_alert_days":                p.RenewalAlertDays,
		"block_signature_without_guarantee": p.BlockSignatureWithout,
		"require_active_for_keys":           p.RequireActiveForKeys,
		"allow_pending_post_sign_types":     p.AllowPendingPostSignKeys,
		"guaranteed_payout_trigger_days":    p.GuaranteedPayoutTriggerDays,
		"include_commission_in_royalties":   p.IncludeCommissionInRoyalties,
		"provider_bindings":                 p.ProviderBindings,
		"bureau_binding":                    p.BureauBinding,
	}
}
