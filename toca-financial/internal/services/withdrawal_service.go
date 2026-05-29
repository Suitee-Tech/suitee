package services

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/oginoino/toca/pkg/events"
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

func (s *WithdrawalService) RequestIdempotent(ctx context.Context, tenantID string, amountCents int64, description, requestedBy, idempotencyKey string) (*withdrawal.Withdrawal, error) {
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	if idempotencyKey == "" {
		return s.Request(ctx, tenantID, amountCents, description, requestedBy)
	}
	externalID := "toca-withdrawal-" + events.DeriveNotificationID(
		idempotencyKey,
		"withdrawal.request",
		tenantID,
		strconv.FormatInt(amountCents, 10),
		strings.TrimSpace(description),
	)
	existing, err := s.repo.GetByExternalID(ctx, tenantID, externalID)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return existing, nil
	}
	w, err := withdrawal.New(tenantID, amountCents, description, requestedBy)
	if err != nil {
		return nil, err
	}
	w.ExternalID = externalID
	if err := s.repo.Create(ctx, w); err != nil {
		if errors.Is(err, withdrawal.ErrWithdrawalAlreadyExists) {
			again, gerr := s.repo.GetByExternalID(ctx, tenantID, externalID)
			if gerr != nil {
				return nil, gerr
			}
			return again, nil
		}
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

func (s *WithdrawalService) ApproveIdempotent(ctx context.Context, tenantID, id, actor string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if w.Status == withdrawal.StatusApproved || w.Status == withdrawal.StatusComplete {
		return w, nil
	}
	return s.Approve(ctx, tenantID, id, actor)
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

func (s *WithdrawalService) SettleIdempotent(ctx context.Context, tenantID, id, actor, externalRef, proofURL string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if w.Status == withdrawal.StatusComplete {
		return w, nil
	}
	return s.Settle(ctx, tenantID, id, actor, externalRef, proofURL)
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

func (s *WithdrawalService) CancelIdempotent(ctx context.Context, tenantID, id, actor string) (*withdrawal.Withdrawal, error) {
	w, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if w == nil {
		return nil, fmt.Errorf("withdrawal not found")
	}
	if w.Status == withdrawal.StatusCancelled {
		return w, nil
	}
	return s.Cancel(ctx, tenantID, id, actor)
}
