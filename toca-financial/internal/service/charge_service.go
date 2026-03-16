package service

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type ChargeService struct {
	repo charge.RepositoryInterface
}

func NewChargeService(repo charge.RepositoryInterface) *ChargeService {
	return &ChargeService{repo: repo}
}

func (s *ChargeService) Create(ctx context.Context, contractID, tenantPartyID, ownerID, propertyID, tenantID string, chargeType charge.ChargeType, description, referenceMonth string, amount float64, dueDate time.Time) (*charge.Charge, error) {
	c := charge.New(contractID, tenantPartyID, ownerID, propertyID, tenantID, chargeType, description, referenceMonth, amount, dueDate)
	if err := s.repo.Create(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *ChargeService) GetByID(ctx context.Context, id string) (*charge.Charge, error) {
	c, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("charge not found")
	}
	return c, nil
}

func (s *ChargeService) Update(ctx context.Context, c *charge.Charge) error {
	existing, err := s.repo.GetByID(ctx, c.ID)
	if err != nil {
		return err
	}
	if existing == nil {
		return fmt.Errorf("charge not found")
	}
	c.TenantID = existing.TenantID
	c.CreatedAt = existing.CreatedAt
	return s.repo.Update(ctx, c)
}

func (s *ChargeService) MarkPaid(ctx context.Context, id, paymentMethod string, paidAmount float64) (*charge.Charge, error) {
	c, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if c == nil {
		return nil, fmt.Errorf("charge not found")
	}
	if c.Status == charge.StatusPaid {
		return nil, fmt.Errorf("charge already paid")
	}
	if c.Status == charge.StatusCancelled {
		return nil, fmt.Errorf("cannot pay cancelled charge")
	}

	now := time.Now()
	c.PaidAt = &now
	c.PaidAmount = &paidAmount
	c.PaymentMethod = paymentMethod

	if paidAmount >= c.TotalAmount {
		c.Status = charge.StatusPaid
	} else {
		c.Status = charge.StatusPartiallyPaid
	}

	if err := s.repo.Update(ctx, c); err != nil {
		return nil, err
	}
	return c, nil
}

func (s *ChargeService) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return s.repo.List(ctx, tenantID, contractID, status, referenceMonth, limit, offset)
}

func (s *ChargeService) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return s.repo.ListOverdue(ctx, tenantID)
}
