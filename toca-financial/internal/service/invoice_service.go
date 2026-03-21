package service

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
)

type InvoiceService struct {
	repo invoice.Repository
}

func NewInvoiceService(repo invoice.Repository) *InvoiceService {
	return &InvoiceService{
		repo: repo,
	}
}

func (s *InvoiceService) Create(ctx context.Context, referenceID, payerID string, amount float64, dueDate time.Time, invType invoice.Type, tenantID string) (*invoice.Invoice, error) {
	if amount <= 0 {
		return nil, errors.New("amount must be greater than zero")
	}

	inv := invoice.New(referenceID, payerID, amount, dueDate, invType, tenantID)
	inv.Status = invoice.StatusIssued // Auto issue for now

	if err := s.repo.Create(ctx, inv); err != nil {
		return nil, err
	}

	return inv, nil
}

func (s *InvoiceService) GetByID(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	inv, err := s.repo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if inv == nil {
		return nil, errors.New("invoice not found")
	}
	if inv.TenantID != tenantID {
		return nil, errors.New("unauthorized")
	}
	return inv, nil
}

func (s *InvoiceService) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	return s.repo.List(ctx, tenantID, status, referenceID)
}

func (s *InvoiceService) Pay(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	inv, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	if inv.Status == invoice.StatusPaid {
		return nil, errors.New("invoice already paid")
	}

	if inv.Status == invoice.StatusCancelled {
		return nil, errors.New("cannot pay cancelled invoice")
	}

	now := time.Now()
	inv.Status = invoice.StatusPaid
	inv.PaidAt = &now

	if err := s.repo.Update(ctx, inv); err != nil {
		return nil, err
	}

	// TODO: Publish invoice.paid event to trigger commission payment

	return inv, nil
}
