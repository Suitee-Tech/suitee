package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain"
)

type PaymentRepository interface {
	Create(ctx context.Context, payment *domain.Payment) error
	GetByID(ctx context.Context, tenantID, id string) (*domain.Payment, error)
	GetByTransactionID(ctx context.Context, tenantID, txID string) (*domain.Payment, error)
	FindByTransactionID(ctx context.Context, txID string) (*domain.Payment, error)
	UpdateStatus(ctx context.Context, tenantID, id string, status domain.PaymentStatus) error
}

type AbacatePayGateway interface {
	CreateBilling(ctx context.Context, req CreateBillingRequest) (*CreateBillingResponse, error)
	GetBillingStatus(ctx context.Context, billingID string) (*BillingStatusResponse, error)
	CancelBilling(ctx context.Context, billingID string) error
}

type PaymentService struct {
	repo       PaymentRepository
	abacatePay AbacatePayGateway
}

func NewPaymentService(repo PaymentRepository, apClient AbacatePayGateway) *PaymentService {
	return &PaymentService{
		repo:       repo,
		abacatePay: apClient,
	}
}

func (s *PaymentService) CreatePayment(ctx context.Context, tenantID string, req domain.CreatePaymentRequest) (*domain.Payment, error) {
	// Map our domain method to AbacatePay method
	var abacateMethod AbacateBillingMethod
	switch req.Method {
	case domain.PaymentMethodPix:
		abacateMethod = AbacateMethodPix
	case domain.PaymentMethodBoleto:
		abacateMethod = AbacateMethodBoleto
	case domain.PaymentMethodCredit:
		abacateMethod = AbacateMethodCredit
	default:
		return nil, errors.New("unsupported payment method")
	}

	customer := &AbacateCustomer{
		Name:  req.Customer.Name,
		Email: req.Customer.Email,
		TaxID: req.Customer.TaxID,
	}
	if req.Customer.Phone != "" {
		customer.Cellphone = req.Customer.Phone
	}

	apReq := CreateBillingRequest{
		Frequency: AbacateFrequencyOneTime,
		Methods:   []AbacateBillingMethod{abacateMethod},
		// For a real app, these URLs should come from config
		ReturnURL:     "https://toca.com.br/payment/success",
		CompletionURL: "https://toca.com.br/payment/completion",
		Products: []AbacateBillingProduct{
			{
				ExternalID:  "TOCA-PAY",
				Name:        "Toca Payment",
				Description: req.Description,
				Quantity:    1,
				Price:       req.Amount, // In cents
			},
		},
		Customer: customer,
	}

	slog.Info("Creating billing in AbacatePay", "amount", req.Amount, "method", req.Method)

	apResp, err := s.abacatePay.CreateBilling(ctx, apReq)
	if err != nil {
		slog.Error("Failed to create billing in AbacatePay", "error", err)
		return nil, fmt.Errorf("failed to process payment with gateway: %w", err)
	}

	if apResp.Error != "" {
		slog.Error("AbacatePay returned error", "error", apResp.Error)
		return nil, fmt.Errorf("gateway error: %s", apResp.Error)
	}

	now := time.Now()
	payment := &domain.Payment{
		TenantID:      tenantID,
		TransactionID: apResp.Data.ID,
		Amount:        req.Amount,
		Method:        req.Method,
		Status:        domain.PaymentStatusPending,
		Description:   req.Description,
		Customer:      req.Customer,
		PaymentURL:    apResp.Data.URL,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	if err := s.repo.Create(ctx, payment); err != nil {
		slog.Error("Failed to save payment to database", "error", err)
		return nil, fmt.Errorf("failed to save payment: %w", err)
	}

	return payment, nil
}

func (s *PaymentService) GetPaymentStatus(ctx context.Context, tenantID, id string) (*domain.Payment, error) {
	payment, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}

	// Optionally, sync status with AbacatePay if it's still pending
	if payment.Status == domain.PaymentStatusPending {
		apStatus, err := s.abacatePay.GetBillingStatus(ctx, payment.TransactionID)
		if err == nil && apStatus != nil {
			var newStatus domain.PaymentStatus
			switch apStatus.Data.Status {
			case "PAID":
				newStatus = domain.PaymentStatusPaid
			case "CANCELLED":
				newStatus = domain.PaymentStatusCanceled
			case "FAILED":
				newStatus = domain.PaymentStatusFailed
			case "REFUNDED":
				newStatus = domain.PaymentStatusRefunded
			default:
				newStatus = domain.PaymentStatusPending
			}

			if newStatus != payment.Status {
				err = s.repo.UpdateStatus(ctx, tenantID, payment.ID.Hex(), newStatus)
				if err != nil {
					slog.Error("Failed to update payment status", "error", err)
				} else {
					payment.Status = newStatus
				}
			}
		} else if err != nil {
			slog.Warn("Failed to sync payment status with gateway", "error", err)
		}
	}

	return payment, nil
}

func (s *PaymentService) CancelPayment(ctx context.Context, tenantID, id string) error {
	payment, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}

	if payment.Status != domain.PaymentStatusPending {
		return errors.New("only pending payments can be canceled")
	}

	err = s.abacatePay.CancelBilling(ctx, payment.TransactionID)
	if err != nil {
		slog.Error("Failed to cancel billing in AbacatePay", "error", err)
		return fmt.Errorf("gateway error: %w", err)
	}

	err = s.repo.UpdateStatus(ctx, tenantID, payment.ID.Hex(), domain.PaymentStatusCanceled)
	if err != nil {
		return fmt.Errorf("failed to update payment status: %w", err)
	}

	return nil
}

func (s *PaymentService) ProcessWebhook(ctx context.Context, payload domain.WebhookPayload) error {
	payment, err := s.repo.FindByTransactionID(ctx, payload.Data.ID)
	if err != nil {
		slog.Warn("Received webhook for unknown transaction", "transaction_id", payload.Data.ID)
		return nil // Return nil so gateway doesn't retry infinitely for unknown TXs
	}

	var newStatus domain.PaymentStatus
	switch payload.Data.Status {
	case "PAID":
		newStatus = domain.PaymentStatusPaid
	case "CANCELLED":
		newStatus = domain.PaymentStatusCanceled
	case "FAILED":
		newStatus = domain.PaymentStatusFailed
	case "REFUNDED":
		newStatus = domain.PaymentStatusRefunded
	default:
		newStatus = domain.PaymentStatusPending
	}

	if payment.Status != newStatus {
		err = s.repo.UpdateStatus(ctx, payment.TenantID, payment.ID.Hex(), newStatus)
		if err != nil {
			slog.Error("Failed to update payment status from webhook", "error", err)
			return err
		}
		slog.Info("Payment status updated via webhook", "payment_id", payment.ID.Hex(), "status", newStatus)
	}

	return nil
}
