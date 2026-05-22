package service

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/withdrawal"
)

// PayoutGateway is the slice of the Abacate Pay client used to move money out.
// *abacate.Client satisfies it.
type PayoutGateway interface {
	CreatePayout(ctx context.Context, in abacate.PayoutInput) (*abacate.Payout, error)
}

// WithdrawalService runs the agency-withdrawal flow: request → approve →
// submit (Abacate Pay payout) → settle (payout webhook).
type WithdrawalService struct {
	repo    withdrawal.Repository
	gateway PayoutGateway
}

func NewWithdrawalService(repo withdrawal.Repository, gateway PayoutGateway) *WithdrawalService {
	return &WithdrawalService{repo: repo, gateway: gateway}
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

// Approve approves a PENDING withdrawal and immediately attempts to submit the
// Abacate Pay payout. A submission failure (including rate limiting) leaves the
// withdrawal APPROVED with LastError set, to be retried via Submit.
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
	s.trySubmit(ctx, w)
	if err := s.repo.Update(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}

// Submit retries the Abacate Pay payout for an APPROVED withdrawal whose first
// submission did not go through (e.g. it was rate-limited).
func (s *WithdrawalService) Submit(ctx context.Context, tenantID, id string) (*withdrawal.Withdrawal, error) {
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
	s.trySubmit(ctx, w)
	if err := s.repo.Update(ctx, w); err != nil {
		return nil, err
	}
	return w, nil
}

// Cancel aborts a withdrawal that has not been submitted yet.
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

// SettleByPayout settles the withdrawal behind an Abacate Pay payout webhook.
// The bool reports whether a withdrawal matched the external id.
func (s *WithdrawalService) SettleByPayout(ctx context.Context, externalID string, completed bool, receiptURL string, feeCents int64) (bool, error) {
	w, err := s.repo.GetByExternalID(ctx, externalID)
	if err != nil {
		return false, err
	}
	if w == nil {
		return false, nil
	}
	if completed {
		w.MarkComplete(receiptURL, feeCents)
	} else {
		w.MarkFailed("Abacate Pay reported the payout as failed")
	}
	if err := s.repo.Update(ctx, w); err != nil {
		return true, err
	}
	return true, nil
}

// trySubmit attempts the Abacate Pay payout, mutating w with the outcome. A
// failure is recorded on the withdrawal (it stays APPROVED) rather than
// returned, so the caller persists w either way.
func (s *WithdrawalService) trySubmit(ctx context.Context, w *withdrawal.Withdrawal) {
	if s.gateway == nil {
		w.RecordSubmitFailure("payout gateway not configured")
		return
	}
	description := w.Description
	if description == "" {
		description = "Saque da imobiliária"
	}
	payout, err := s.gateway.CreatePayout(ctx, abacate.PayoutInput{
		ExternalID:  w.ExternalID,
		AmountCents: w.AmountCents,
		Description: description,
	})
	if err != nil {
		w.RecordSubmitFailure(err.Error())
		return
	}
	if err := w.MarkSubmitted(payout.ID); err != nil {
		w.RecordSubmitFailure(err.Error())
	}
}
