package service

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain"
)

// PaymentRepository persists Payment aggregates.
type PaymentRepository interface {
	Create(ctx context.Context, payment *domain.Payment) error
	GetByID(ctx context.Context, tenantID, id string) (*domain.Payment, error)
	FindByTransactionID(ctx context.Context, txID string) (*domain.Payment, error)
	Update(ctx context.Context, payment *domain.Payment) error
}

// AbacatePayGateway is the slice of the Abacate Pay v2 client the payment
// service depends on. *abacate.Client satisfies it.
type AbacatePayGateway interface {
	CreateProduct(ctx context.Context, in abacate.ProductInput) (*abacate.Product, error)
	CreateCheckout(ctx context.Context, in abacate.CheckoutInput) (*abacate.Checkout, error)
	GetCheckout(ctx context.Context, id string) (*abacate.Checkout, error)
}

type PaymentService struct {
	repo       PaymentRepository
	abacatePay AbacatePayGateway
}

func NewPaymentService(repo PaymentRepository, gateway AbacatePayGateway) *PaymentService {
	return &PaymentService{repo: repo, abacatePay: gateway}
}

var errGatewayUnavailable = errors.New("payment gateway not configured")

// CreatePayment registers an Abacate Pay v2 checkout for a one-off amount. Each
// payment gets its own ephemeral product, since v2 checkouts charge products
// rather than inline amounts.
func (s *PaymentService) CreatePayment(ctx context.Context, tenantID string, req domain.CreatePaymentRequest) (*domain.Payment, error) {
	if s.abacatePay == nil {
		return nil, errGatewayUnavailable
	}

	method, err := mapPaymentMethod(req.Method)
	if err != nil {
		return nil, err
	}

	externalRef := "toca-payment-" + uuid.New().String()

	product, err := s.abacatePay.CreateProduct(ctx, abacate.ProductInput{
		ExternalID: externalRef,
		Name:       paymentProductName(req.Description),
		PriceCents: req.Amount,
		Currency:   "BRL",
	})
	if err != nil {
		slog.Error("Failed to create Abacate product", "error", err)
		return nil, fmt.Errorf("failed to process payment with gateway: %w", err)
	}

	checkout, err := s.abacatePay.CreateCheckout(ctx, abacate.CheckoutInput{
		ProductID:  product.ID,
		Quantity:   1,
		Method:     method,
		ExternalID: externalRef,
		Customer: &abacate.CustomerInfo{
			Name:      req.Customer.Name,
			Email:     req.Customer.Email,
			TaxID:     req.Customer.TaxID,
			Cellphone: req.Customer.Phone,
		},
		Metadata: map[string]any{"tenant_id": tenantID},
	})
	if err != nil {
		slog.Error("Failed to create Abacate checkout", "error", err)
		return nil, fmt.Errorf("failed to process payment with gateway: %w", err)
	}

	now := time.Now()
	payment := &domain.Payment{
		TenantID:         tenantID,
		TransactionID:    checkout.ID,
		AbacateProductID: product.ID,
		APIVersion:       "2",
		Amount:           req.Amount,
		Method:           req.Method,
		Status:           domain.PaymentStatusPending,
		Description:      req.Description,
		Customer:         req.Customer,
		PaymentURL:       checkout.URL,
		CreatedAt:        now,
		UpdatedAt:        now,
	}
	if err := s.repo.Create(ctx, payment); err != nil {
		slog.Error("Failed to save payment", "error", err)
		return nil, fmt.Errorf("failed to save payment: %w", err)
	}
	return payment, nil
}

// GetPaymentStatus returns the payment, syncing a still-pending v2 checkout
// against the gateway. Legacy v1 payments are terminal and never synced.
func (s *PaymentService) GetPaymentStatus(ctx context.Context, tenantID, id string) (*domain.Payment, error) {
	payment, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if payment.Status != domain.PaymentStatusPending || payment.APIVersion != "2" || s.abacatePay == nil {
		return payment, nil
	}

	checkout, err := s.abacatePay.GetCheckout(ctx, payment.TransactionID)
	if err != nil {
		slog.Warn("Failed to sync payment status with gateway", "error", err)
		return payment, nil
	}
	if newStatus := mapCheckoutStatus(checkout.Status); newStatus != "" && newStatus != payment.Status {
		payment.Status = newStatus
		payment.UpdatedAt = time.Now()
		if err := s.repo.Update(ctx, payment); err != nil {
			slog.Error("Failed to update payment status", "error", err)
		}
	}
	return payment, nil
}

// CancelPayment marks a pending payment cancelled. Abacate Pay v2 has no
// checkout-cancel endpoint, so the hosted checkout is simply left to expire.
func (s *PaymentService) CancelPayment(ctx context.Context, tenantID, id string) error {
	payment, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return err
	}
	if payment.Status != domain.PaymentStatusPending {
		return errors.New("only pending payments can be canceled")
	}
	payment.Status = domain.PaymentStatusCanceled
	payment.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, payment); err != nil {
		return fmt.Errorf("failed to update payment status: %w", err)
	}
	return nil
}

// MarkPaidByCheckoutID flips a payment to PAID from a billing.paid webhook. An
// unknown checkout id is acknowledged (nil error) so Abacate Pay stops retrying.
func (s *PaymentService) MarkPaidByCheckoutID(ctx context.Context, checkoutID string) error {
	payment, err := s.repo.FindByTransactionID(ctx, checkoutID)
	if err != nil {
		slog.Warn("Webhook for unknown checkout", "checkout_id", checkoutID)
		return nil
	}
	if payment.Status == domain.PaymentStatusPaid {
		return nil
	}
	payment.Status = domain.PaymentStatusPaid
	payment.UpdatedAt = time.Now()
	if err := s.repo.Update(ctx, payment); err != nil {
		return fmt.Errorf("failed to update payment from webhook: %w", err)
	}
	slog.Info("Payment marked paid via webhook", "checkout_id", checkoutID)
	return nil
}

// mapPaymentMethod translates a domain method to an Abacate Pay v2 checkout
// method. BOLETO has no v2 equivalent and is rejected.
func mapPaymentMethod(m domain.PaymentMethod) (abacate.CheckoutMethod, error) {
	switch m {
	case domain.PaymentMethodPix, "":
		return abacate.MethodPix, nil
	case domain.PaymentMethodCredit:
		return abacate.MethodCard, nil
	case domain.PaymentMethodBoleto:
		return "", errors.New("boleto is not supported by the Abacate Pay v2 API")
	default:
		return "", fmt.Errorf("unsupported payment method: %s", m)
	}
}

func mapCheckoutStatus(status string) domain.PaymentStatus {
	switch status {
	case "PAID":
		return domain.PaymentStatusPaid
	case "CANCELLED":
		return domain.PaymentStatusCanceled
	case "REFUNDED":
		return domain.PaymentStatusRefunded
	case "EXPIRED":
		return domain.PaymentStatusFailed
	case "PENDING":
		return domain.PaymentStatusPending
	default:
		return ""
	}
}

// paymentProductName derives a safe Abacate product name from the payment
// description, trimmed to 60 runes.
func paymentProductName(description string) string {
	name := strings.TrimSpace(description)
	if name == "" {
		return "Pagamento Toca"
	}
	if r := []rune(name); len(r) > 60 {
		return string(r[:60])
	}
	return name
}
