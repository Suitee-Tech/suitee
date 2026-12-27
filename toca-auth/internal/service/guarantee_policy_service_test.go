package service

import (
	"context"
	"testing"

	"github.com/oginoino/toca-auth/internal/domain/tenantsettings"
	"github.com/oginoino/toca/pkg/events"
	"github.com/stretchr/testify/require"
)

type recordingPolicyBus struct {
	events []events.Event
}

func (b *recordingPolicyBus) Publish(_ context.Context, e events.Event) error {
	b.events = append(b.events, e)
	return nil
}
func (b *recordingPolicyBus) PublishReliable(ctx context.Context, e events.Event) error {
	return b.Publish(ctx, e)
}
func (b *recordingPolicyBus) Subscribe(string, events.EventHandler) error { return nil }
func (b *recordingPolicyBus) SubscribeWithQueue(string, string, events.EventHandler) error {
	return nil
}
func (b *recordingPolicyBus) Close() error { return nil }

type fakeGuaranteePolicyRepo struct {
	policies map[string]tenantsettings.GuaranteePolicy
}

func (f *fakeGuaranteePolicyRepo) GetGuaranteePolicy(_ context.Context, tenantID string) (tenantsettings.GuaranteePolicy, bool, error) {
	p, ok := f.policies[tenantID]
	return p, ok, nil
}

func (f *fakeGuaranteePolicyRepo) UpsertGuaranteePolicy(_ context.Context, tenantID string, policy tenantsettings.GuaranteePolicy, updatedBy string, expectedRevision *int64) (tenantsettings.GuaranteePolicy, error) {
	if f.policies == nil {
		f.policies = make(map[string]tenantsettings.GuaranteePolicy)
	}
	prev := f.policies[tenantID]
	if expectedRevision != nil && prev.Revision != *expectedRevision {
		return tenantsettings.GuaranteePolicy{}, tenantsettings.ErrGuaranteePolicyConflict
	}
	policy.Revision = prev.Revision + 1
	policy.UpdatedBy = updatedBy
	policy.Source = "tenant_settings"
	f.policies[tenantID] = policy
	return policy, nil
}

func TestGuaranteePolicyService_DefaultsAndValidation(t *testing.T) {
	tenantID := "11111111-1111-1111-1111-111111111111"
	repo := &fakeGuaranteePolicyRepo{}
	bus := &recordingPolicyBus{}
	svc := NewGuaranteePolicyService(repo).WithEventBus(bus)

	got, err := svc.Get(context.Background(), tenantID)
	require.NoError(t, err)
	require.Equal(t, "platform_default", got.Source)
	require.Equal(t, 3.0, got.DefaultIncomeMultiple)
	require.Equal(t, 15, got.GuaranteedPayoutTriggerDays)
	require.True(t, got.BlockSignatureWithout)
	require.True(t, got.RequireActiveForKeys)
	require.Len(t, got.EnabledTypes, 8)

	// Invalid type rejected
	bad := got
	bad.EnabledTypes = []string{"UNKNOWN_TYPE"}
	_, err = svc.Update(context.Background(), tenantID, bad, "actor-1")
	require.Error(t, err)

	// Secret ref with whitespace rejected (never store raw tokens)
	badRef := got
	badRef.ProviderBindings = map[string]tenantsettings.GuaranteeProviderBinding{
		"SEGURO_FIANCA": {Code: "porto", SecretRef: "Bearer secret token"},
	}
	_, err = svc.Update(context.Background(), tenantID, badRef, "actor-1")
	require.Error(t, err)

	// Valid update increments revision and preserves false booleans
	valid := got
	valid.EnabledTypes = []string{"seguro_fianca", "FIADOR", "FIADOR"}
	valid.DefaultIncomeMultiple = 3.5
	valid.RenewalAlertDays = []int{30, 60, 30}
	valid.BlockSignatureWithout = false
	valid.RequireActiveForKeys = false
	valid.GuaranteedPayoutTriggerDays = 20
	valid.ProviderBindings = map[string]tenantsettings.GuaranteeProviderBinding{
		"SEGURO_FIANCA": {Code: "manual", SecretRef: "arn:aws:secretsmanager:sa-east-1:123:secret:porto"},
	}

	updated, err := svc.Update(context.Background(), tenantID, valid, "actor-1")
	require.NoError(t, err)
	require.Equal(t, int64(1), updated.Revision)
	require.Equal(t, "tenant_settings", updated.Source)
	require.Equal(t, []string{"SEGURO_FIANCA", "FIADOR"}, updated.EnabledTypes)
	require.Equal(t, []int{60, 30}, updated.RenewalAlertDays)
	require.Equal(t, 20, updated.GuaranteedPayoutTriggerDays)
	require.False(t, updated.BlockSignatureWithout)
	require.False(t, updated.RequireActiveForKeys)
	require.Len(t, bus.events, 1)
	require.Equal(t, "tenant.guarantee_policy_updated", bus.events[0].Name())

	staleRev := int64(0)
	_, err = svc.UpdateWithRevision(context.Background(), tenantID, valid, "actor-2", &staleRev)
	require.ErrorIs(t, err, tenantsettings.ErrGuaranteePolicyConflict)

	currentRev := int64(1)
	updated2, err := svc.UpdateWithRevision(context.Background(), tenantID, valid, "actor-2", &currentRev)
	require.NoError(t, err)
	require.Equal(t, int64(2), updated2.Revision)
	require.Len(t, bus.events, 2)
}
