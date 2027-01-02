package service

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/stretchr/testify/require"
)

func TestMFAService_VerifyScopedStepUp_SecurityInvariants(t *testing.T) {
	ctx := context.Background()
	_, mfaSvc, _, credRepo, accRepo, _, store, _, _ := buildMFATestHarness(t, true)

	acc := &account.Account{
		ID:         "acc-gw-1",
		Type:       account.AccountTypeIndividual,
		Individual: &user.User{ID: "acc-gw-1", Email: "admin@imob.example", FullName: "Admin", Role: "user", IsActive: true},
	}
	accRepo.byID[acc.ID] = acc
	accRepo.byEmail[acc.Individual.Email] = acc

	require.NoError(t, credRepo.CreateService(ctx, &auth.Credential{
		ID:               acc.ID,
		AccountID:        acc.ID,
		Email:            acc.Individual.Email,
		TwoFactorEnabled: false,
		TwoFactorMethod:  "email",
	}))

	// 1. Production action MUST fail closed when TwoFactorEnabled == false.
	err := mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "123456")
	require.ErrorIs(t, err, auth.ErrStepUpRequired)

	// Enable 2FA on credential.
	cred, _ := credRepo.GetByAccountIDService(ctx, acc.ID)
	cred.TwoFactorEnabled = true
	require.NoError(t, credRepo.UpdateCredentialService(ctx, cred))

	// 2. Cross-purpose replay: a login code in mfa:email:<accountID> MUST be rejected.
	_, err = issueStoredCode(ctx, store, mfaEmailCodeRedisPrefix, acc.ID, mfaCodeTTL)
	require.NoError(t, err)
	loginHash := hashVerificationCode("111222")
	require.NoError(t, store.Set(ctx, codeKey(mfaEmailCodeRedisPrefix, acc.ID), formatStoredCodeRecord(loginHash, 0, ""), mfaCodeTTL))
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "111222")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 3. Purpose/tenant/resource-scoped code: prevHash MUST be rejected.
	scopeID := scopedStepUpIdentifier(acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1")
	currHash := hashVerificationCode("654321")
	prevHash := hashVerificationCode("999888")
	require.NoError(t, store.Set(ctx, codeKey(mfaStepUpEmailCodeRedisPrefix, scopeID), formatStoredCodeRecord(currHash, 0, prevHash), mfaCodeTTL))
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "999888")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 4. Same code MUST be rejected for a different tenant or resource.
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-b", "payment_gateway.production.activate", "gw-1", "654321")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-2", "654321")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 5. Exact tenant + action + resource succeeds ONCE, then replay fails.
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "654321")
	require.NoError(t, err)
	err = mfaSvc.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "654321")
	require.ErrorIs(t, err, auth.ErrInvalidMFACode)

	// 6. Release mode with nil OTP store MUST fail closed with ErrAuthUpstreamUnavailable (503).
	t.Setenv("APP_ENV", "production")
	t.Setenv("APP_MODE", "release")
	mfaNoRedis := NewMFAService(nil, credRepo, accRepo, accRepo, nil, nil, nil)
	err = mfaNoRedis.VerifyScopedStepUp(ctx, acc.ID, "tenant-a", "payment_gateway.production.activate", "gw-1", "654321")
	require.ErrorIs(t, err, ErrAuthUpstreamUnavailable)
	require.False(t, mfaNoRedis.claimUsedTOTPCode(ctx, acc.ID, "123456"))
	_ = time.Second
}
