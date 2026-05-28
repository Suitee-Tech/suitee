package services

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-financial/internal/domain/withdrawal"
)

// WithdrawalService runs the agency-withdrawal flow: request → approve →
// settle MANUALLY. With no payment gateway, settlement is an operator
// action: the money is moved off-platform (PIX, TED) and the operator
// records a manual external reference + optional proof when marking the
// withdrawal processed.
type WithdrawalService struct {
	repo withdrawal.Repository
}

func NewWithdrawalService(repo withdrawal.Repository) *WithdrawalService {
	return &WithdrawalService{repo: repo}
}

// Request creates a PENDING withdrawal awaiting approval.
func (s *WithdrawalService) Request(ctx context.Context, tenantID string, amountCents int64, description, requestedBy string) (*withdrawal.Withdrawal, error) {
	w, err := withdrawal.New(tenantID, amountCents, description, requestedBy)
	if err != nil {
		return nil, err
	}
	if err := s.repo.Create(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}

func (s *WithdrawalService) GetByID(ctx context.Context, tenantID, id string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	return w, nil
}

func (s *WithdrawalService) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*withdrawal.Withdrawal, int64, error) {
	return s.repo.List(ctx, tenantID, status, limit, offset)
}

// Approve approves a PENDING withdrawal, moving it to APPROVED so an
// operator can settle it manually.
func (s *WithdrawalService) Approve(ctx context.Context, tenantID, id, actor string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if err := w.Approve(actor); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}

// Settle records the MANUAL settlement of an APPROVED withdrawal: the
// operator moved the money off-platform and supplies an optional external
// reference (PIX/TED end-to-end id) and proof URL (comprovante). The
// withdrawal transitions to its terminal COMPLETE state.
func (s *WithdrawalService) Settle(ctx context.Context, tenantID, id, actor, externalRef, proofURL string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if w.Status != withdrawal.StatusApproved {
		return nil, withdrawal.ErrNotApproved
	}
	if err := w.MarkSettledManually(actor, externalRef, proofURL); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}

// Cancel aborts a withdrawal that has not been settled yet.
func (s *WithdrawalService) Cancel(ctx context.Context, tenantID, id, actor string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if err := w.Cancel(actor); err != nil {
		return nil, err
	}
	if err := s.repo.Update(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}
