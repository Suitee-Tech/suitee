package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/commission"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type commissionLifecycleRepo struct {
	CommissionRepository
	commission *commission.Commission
	forceErr   error
	casWrites  int
}

func (r *commissionLifecycleRepo) GetByID(_ context.Context, tenantID, id string) (*commission.Commission, error) {
	if r.commission == nil || r.commission.TenantID != tenantID || r.commission.ID != id {
		return nil, nil
	}
	return cloneCommissionForTest(r.commission), nil
}

func (r *commissionLifecycleRepo) Update(_ context.Context, updated *commission.Commission) error {
	r.commission = cloneCommissionForTest(updated)
	return nil
}

func (r *commissionLifecycleRepo) UpdateIfStatus(_ context.Context, updated *commission.Commission, expected commission.Status, expectedUpdatedAt time.Time) error {
	if r.forceErr != nil {
		return r.forceErr
	}
	if r.commission.Status != expected || !r.commission.UpdatedAt.Equal(expectedUpdatedAt) {
		return commission.ErrConcurrentTransition
	}
	r.casWrites++
	r.commission = cloneCommissionForTest(updated)
	return nil
}

func TestLinkedCommissionRejectsDirectLifecycleButAllowsOwningPayout(t *testing.T) {
	linked := commission.New("deal-linked-lifecycle", "broker-linked-lifecycle", 100, "tenant-linked-lifecycle")
	linked.PayoutOrderID = "payout-owner"
	repo := &commissionLifecycleRepo{commission: linked}
	service := NewCommissionService(repo)

	_, err := service.Approve(context.Background(), linked.TenantID, linked.ID)
	require.ErrorIs(t, err, commission.ErrLinkedPayoutLifecycleManaged)
	assert.Equal(t, commission.StatusPending, repo.commission.Status)
	assert.Zero(t, repo.casWrites)

	_, err = service.ApproveFromPayout(context.Background(), linked.TenantID, linked.ID, "different-payout")
	require.ErrorIs(t, err, commission.ErrLinkedPayoutMismatch)
	assert.Equal(t, commission.StatusPending, repo.commission.Status)

	approved, err := service.ApproveFromPayout(context.Background(), linked.TenantID, linked.ID, linked.PayoutOrderID)
	require.NoError(t, err)
	assert.Equal(t, commission.StatusApproved, approved.Status)
	assert.Equal(t, commission.StatusApproved, repo.commission.Status)
	assert.Equal(t, 1, repo.casWrites)
}

func TestStandaloneCommissionCASConflictDoesNotOverwriteNewerState(t *testing.T) {
	standalone := commission.New("deal-cas", "broker-cas", 100, "tenant-cas")
	repo := &commissionLifecycleRepo{commission: standalone, forceErr: commission.ErrConcurrentTransition}
	service := NewCommissionService(repo)

	_, err := service.Approve(context.Background(), standalone.TenantID, standalone.ID)

	require.ErrorIs(t, err, commission.ErrConcurrentTransition)
	assert.Equal(t, commission.StatusPending, repo.commission.Status)
	assert.Zero(t, repo.casWrites)
}

func TestPaidCommissionCanAttachMissingPaymentEvidence(t *testing.T) {
	paid := commission.New("deal-proof", "broker-proof", 100, "tenant-proof")
	paid.Status = commission.StatusPaid
	paidAt := time.Now().Add(-time.Hour)
	paid.PaidAt = &paidAt
	repo := &commissionLifecycleRepo{commission: paid}
	service := NewCommissionService(repo)

	updated, err := service.MarkPaidWithProof(
		context.Background(),
		paid.TenantID,
		paid.ID,
		"https://files.example/commission-proof.pdf",
		"PIX conferido no extrato",
	)

	require.NoError(t, err)
	assert.Equal(t, commission.StatusPaid, updated.Status)
	assert.True(t, updated.PaidAt.Equal(paidAt))
	assert.Equal(t, "https://files.example/commission-proof.pdf", updated.ProofURL)
	assert.Equal(t, "PIX conferido no extrato", updated.Note)
	assert.Equal(t, 1, repo.casWrites)
}

func TestPaidCommissionEvidenceRetryIsNoOp(t *testing.T) {
	paid := commission.New("deal-proof-retry", "broker-proof-retry", 100, "tenant-proof-retry")
	paid.Status = commission.StatusPaid
	paid.ProofURL = "https://files.example/commission-proof.pdf"
	paid.Note = "PIX conferido no extrato"
	repo := &commissionLifecycleRepo{commission: paid}
	service := NewCommissionService(repo)

	updated, err := service.MarkPaidWithProof(
		context.Background(),
		paid.TenantID,
		paid.ID,
		paid.ProofURL,
		paid.Note,
	)

	require.NoError(t, err)
	assert.Equal(t, paid.ProofURL, updated.ProofURL)
	assert.Zero(t, repo.casWrites)
}
