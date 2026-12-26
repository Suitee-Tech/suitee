package services

import (
	"context"
	"strings"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
)

// AuthGuaranteePolicyAdapter adapts clients.AuthClient to GuaranteePolicyProvider.
type AuthGuaranteePolicyAdapter struct {
	client *clients.AuthClient
}

func NewAuthGuaranteePolicyAdapter(c *clients.AuthClient) *AuthGuaranteePolicyAdapter {
	return &AuthGuaranteePolicyAdapter{client: c}
}

func (a *AuthGuaranteePolicyAdapter) GetGuaranteePolicy(ctx context.Context, tenantID string) (guarantee.Policy, error) {
	if a == nil || a.client == nil {
		return guarantee.DefaultPolicy(), nil
	}
	remote, err := a.client.GetGuaranteePolicy(ctx, tenantID)
	if err != nil {
		return guarantee.Policy{}, err
	}
	out := guarantee.Policy{
		DefaultIncomeMultiple:        remote.DefaultIncomeMultiple,
		OCRConfidenceThreshold:       remote.OCRConfidenceThreshold,
		DocMaxAgeDays:                remote.DocMaxAgeDays,
		MatriculaMaxAgeDays:          remote.MatriculaMaxAgeDays,
		RenewalAlertDays:             append([]int(nil), remote.RenewalAlertDays...),
		BlockSignatureWithout:        remote.BlockSignatureWithout,
		RequireActiveForKeys:         remote.RequireActiveForKeys,
		AllowPendingPostSignKeys:     append([]string(nil), remote.AllowPendingPostSignKeys...),
		GuaranteedPayoutTriggerDays:  remote.GuaranteedPayoutTriggerDays,
		IncludeCommissionInRoyalties: remote.IncludeCommissionInRoyalties,
		BureauBinding: guarantee.ProviderBinding{
			Code:      remote.BureauBinding.Code,
			SecretRef: remote.BureauBinding.SecretRef,
		},
	}
	for _, raw := range remote.EnabledTypes {
		t := guarantee.Type(strings.ToUpper(strings.TrimSpace(raw)))
		if guarantee.ValidType(t) {
			out.EnabledTypes = append(out.EnabledTypes, t)
		}
	}
	if len(remote.ProviderBindings) > 0 {
		out.ProviderBindings = make(map[guarantee.Type]guarantee.ProviderBinding, len(remote.ProviderBindings))
		for k, v := range remote.ProviderBindings {
			t := guarantee.Type(strings.ToUpper(strings.TrimSpace(k)))
			if guarantee.ValidType(t) {
				out.ProviderBindings[t] = guarantee.ProviderBinding{Code: v.Code, SecretRef: v.SecretRef}
			}
		}
	}
	return out, nil
}

// PropertyGuaranteeProvider returns property-level accepted guarantee overrides.
type PropertyGuaranteeProvider interface {
	GetAcceptedGuarantees(ctx context.Context, tenantID, propertyID string) ([]guarantee.Type, error)
}

// CorePropertyGuaranteeAdapter adapts clients.PropertyClient to PropertyGuaranteeProvider.
type CorePropertyGuaranteeAdapter struct {
	client *clients.PropertyClient
}

func NewCorePropertyGuaranteeAdapter(c *clients.PropertyClient) *CorePropertyGuaranteeAdapter {
	return &CorePropertyGuaranteeAdapter{client: c}
}

func (a *CorePropertyGuaranteeAdapter) GetAcceptedGuarantees(ctx context.Context, tenantID, propertyID string) ([]guarantee.Type, error) {
	if a == nil || a.client == nil || strings.TrimSpace(propertyID) == "" {
		return nil, nil
	}
	prop, err := a.client.GetProperty(ctx, tenantID, propertyID)
	if err != nil || prop == nil {
		return nil, err
	}
	if len(prop.AcceptedGuarantees) == 0 {
		return nil, nil
	}
	out := make([]guarantee.Type, 0, len(prop.AcceptedGuarantees))
	for _, raw := range prop.AcceptedGuarantees {
		t := guarantee.Type(strings.ToUpper(strings.TrimSpace(raw)))
		if guarantee.ValidType(t) {
			out = append(out, t)
		}
	}
	return out, nil
}
