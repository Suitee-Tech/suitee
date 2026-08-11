package services

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/metrics"
	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
)

type InvoiceService struct {
	repo     invoice.Repository
	eventBus events.EventBus
}

func NewInvoiceService(repo invoice.Repository, eventBus events.EventBus) *InvoiceService {
	return &InvoiceService{
		repo:     repo,
		eventBus: eventBus,
	}
}

func (s *InvoiceService) Create(ctx context.Context, referenceID, payerID string, amount float64, dueDate time.Time, invType invoice.Type, tenantID string) (*invoice.Invoice, error) {
	return s.CreateWithSource(ctx, referenceID, payerID, amount, dueDate, invType, tenantID, "")
}

func (s *InvoiceService) CreateWithSource(ctx context.Context, referenceID, payerID string, amount float64, dueDate time.Time, invType invoice.Type, tenantID, sourceEventID string) (*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.create", "tenantID", tenantID)

	inv, err := invoice.New(referenceID, payerID, amount, dueDate, invType, tenantID)
	if err != nil {
		log.Error("failed to create invoice entity", "error", err)
		return nil, err
	}

	inv.Status = invoice.StatusIssued // Auto issue for now
	inv.SourceEventID = sourceEventID

	if err := s.repo.Create(ctx, inv); err != nil {
		if errors.Is(err, invoice.ErrInvoiceAlreadyExists) && sourceEventID != "" {
			existing, gerr := s.repo.GetBySourceEventID(ctx, tenantID, sourceEventID)
			if gerr != nil {
				log.Error("failed to fetch existing invoice on idempotency conflict", "error", gerr)
				return nil, gerr
			}
			if existing != nil {
				log.Info("invoice idempotency: returning existing invoice", "invoiceID", existing.ID)
				return existing, nil
			}
		}
		log.Error("failed to save invoice", "error", err)
		return nil, err
	}

	log.Info("invoice created successfully", "invoiceID", inv.ID)
	return inv, nil
}

func (s *InvoiceService) GetByID(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.getByID", "tenantID", tenantID, "invoiceID", id)

	inv, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		log.Error("failed to fetch invoice", "error", err)
		return nil, err
	}
	if inv == nil {
		return nil, errors.New("invoice not found")
	}
	if inv.TenantID != tenantID {
		return nil, errors.New("unauthorized access to invoice")
	}
	return inv, nil
}

func (s *InvoiceService) GetByReferenceID(ctx context.Context, tenantID, referenceID string) ([]*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.getByReferenceID", "tenantID", tenantID, "referenceID", referenceID)

	invoices, err := s.repo.GetByReferenceID(ctx, tenantID, referenceID)
	if err != nil {
		log.Error("failed to fetch invoices by reference", "error", err)
		return nil, err
	}
	return invoices, nil
}

func (s *InvoiceService) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.list", "tenantID", tenantID)

	invoices, err := s.repo.List(ctx, tenantID, status, referenceID)
	if err != nil {
		log.Error("failed to list invoices", "error", err)
		return nil, err
	}
	return invoices, nil
}

func (s *InvoiceService) Search(ctx context.Context, tenantID string, filter invoice.SearchFilter) ([]*invoice.Invoice, int64, error) {
	return s.repo.Search(ctx, tenantID, filter)
}

func (s *InvoiceService) Pay(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.pay", "tenantID", tenantID, "invoiceID", id)

	inv, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	if err := inv.Pay(); err != nil {
		log.Error("failed to pay invoice", "error", err)
		return nil, err
	}

	if err := s.repo.Update(ctx, inv); err != nil {
		log.Error("failed to update invoice after payment", "error", err)
		return nil, err
	}

	log.Info("invoice paid successfully")
	if s.eventBus != nil {
		paidAt := ""
		if inv.PaidAt != nil {
			paidAt = inv.PaidAt.UTC().Format(time.RFC3339)
		}
		evt := contracts.InvoicePaidEvent{
			EventIDVal: events.DeriveNotificationID("invoice.paid", inv.TenantID, inv.ID),
			Data: contracts.InvoicePaidEventPayload{
				InvoiceID:   inv.ID,
				TenantID:    inv.TenantID,
				ReferenceID: inv.ReferenceID,
				Type:        string(inv.Type),
				Amount:      inv.Amount,
				Currency:    inv.Currency,
				PaidAt:      paidAt,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Error("failed to enqueue invoice.paid event", "error", err, "invoiceID", inv.ID)
		}
	}
	metrics.IncInvoicePaid(string(inv.Type))

	return inv, nil
}

func (s *InvoiceService) PayIdempotent(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	log := logger.FromContext(ctx).With("operation", "invoice.pay_idempotent", "tenantID", tenantID, "invoiceID", id)
	inv, err := s.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if inv.Status == invoice.StatusPaid {
		return inv, nil
	}
	if err := inv.Pay(); err != nil {
		log.Error("failed to pay invoice", "error", err)
		return nil, err
	}
	if err := s.repo.Update(ctx, inv); err != nil {
		log.Error("failed to update invoice after payment", "error", err)
		return nil, err
	}
	log.Info("invoice paid successfully")
	if s.eventBus != nil {
		paidAt := ""
		if inv.PaidAt != nil {
			paidAt = inv.PaidAt.UTC().Format(time.RFC3339)
		}
		evt := contracts.InvoicePaidEvent{
			EventIDVal: events.DeriveNotificationID("invoice.paid", inv.TenantID, inv.ID),
			Data: contracts.InvoicePaidEventPayload{
				InvoiceID:   inv.ID,
				TenantID:    inv.TenantID,
				ReferenceID: inv.ReferenceID,
				Type:        string(inv.Type),
				Amount:      inv.Amount,
				Currency:    inv.Currency,
				PaidAt:      paidAt,
			},
		}
		if err := s.eventBus.PublishReliable(ctx, evt); err != nil {
			log.Error("failed to enqueue invoice.paid event", "error", err, "invoiceID", inv.ID)
		}
	}
	metrics.IncInvoicePaid(string(inv.Type))
	return inv, nil
}
