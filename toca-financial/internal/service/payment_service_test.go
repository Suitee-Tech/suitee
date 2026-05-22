package service_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type mockPaymentRepo struct {
	byID map[string]*domain.Payment
	byTx map[string]string
}

func newMockPaymentRepo() *mockPaymentRepo {
	return &mockPaymentRepo{byID: map[string]*domain.Payment{}, byTx: map[string]string{}}
}

func (m *mockPaymentRepo) Create(_ context.Context, p *domain.Payment) error {
	if p.ID == "" {
		p.ID = uuid.New().String()
	}
	m.byID[p.ID] = p
	m.byTx[p.TransactionID] = p.ID
	return nil
}

func (m *mockPaymentRepo) GetByID(_ context.Context, _, id string) (*domain.Payment, error) {
	if p, ok := m.byID[id]; ok {
		return p, nil
	}
	return nil, errors.New("payment not found")
}

func (m *mockPaymentRepo) FindByTransactionID(_ context.Context, txID string) (*domain.Payment, error) {
	if id, ok := m.byTx[txID]; ok {
		return m.byID[id], nil
	}
	return nil, errors.New("payment not found")
}

func (m *mockPaymentRepo) Update(_ context.Context, p *domain.Payment) error {
	m.byID[p.ID] = p
	m.byTx[p.TransactionID] = p.ID
	return nil
}

type mockAbacateGateway struct {
	checkoutStatus string
	createErr      error
}

func (m *mockAbacateGateway) CreateProduct(_ context.Context, in abacate.ProductInput) (*abacate.Product, error) {
	if m.createErr != nil {
		return nil, m.createErr
	}
	return &abacate.Product{ID: "prod_123", ExternalID: in.ExternalID, Name: in.Name, PriceCents: in.PriceCents, Currency: "BRL"}, nil
}

func (m *mockAbacateGateway) CreateCheckout(_ context.Context, in abacate.CheckoutInput) (*abacate.Checkout, error) {
	if m.createErr != nil {
		return nil, m.createErr
	}
	return &abacate.Checkout{ID: "chk_123", ExternalID: in.ExternalID, URL: "https://pay.abacatepay.com/chk_123", Status: "PENDING"}, nil
}

func (m *mockAbacateGateway) GetCheckout(_ context.Context, id string) (*abacate.Checkout, error) {
	status := m.checkoutStatus
	if status == "" {
		status = "PENDING"
	}
	return &abacate.Checkout{ID: id, Status: status}, nil
}

func TestPaymentService_CreatePayment(t *testing.T) {
	repo := newMockPaymentRepo()
	svc := service.NewPaymentService(repo, &mockAbacateGateway{})

	payment, err := svc.CreatePayment(context.Background(), "tenant_1", domain.CreatePaymentRequest{
		Amount:      1000,
		Method:      domain.PaymentMethodPix,
		Description: "Test Payment",
		Customer:    domain.PaymentCustomer{Name: "Test User", Email: "test@example.com", TaxID: "12345678901"},
	})
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if payment.TransactionID != "chk_123" {
		t.Errorf("expected transaction id chk_123, got %s", payment.TransactionID)
	}
	if payment.AbacateProductID != "prod_123" {
		t.Errorf("expected product id prod_123, got %s", payment.AbacateProductID)
	}
	if payment.APIVersion != "2" {
		t.Errorf("expected api version 2, got %s", payment.APIVersion)
	}
	if payment.Status != domain.PaymentStatusPending {
		t.Errorf("expected status PENDING, got %s", payment.Status)
	}
}

func TestPaymentService_CreatePayment_GatewayUnavailable(t *testing.T) {
	svc := service.NewPaymentService(newMockPaymentRepo(), nil)
	_, err := svc.CreatePayment(context.Background(), "tenant_1", domain.CreatePaymentRequest{
		Amount:      1000,
		Method:      domain.PaymentMethodPix,
		Description: "x",
		Customer:    domain.PaymentCustomer{Name: "n", Email: "e@e.com", TaxID: "1"},
	})
	if err == nil {
		t.Fatal("expected an error when the gateway is not configured")
	}
}

func TestPaymentService_GetPaymentStatus_Syncs(t *testing.T) {
	repo := newMockPaymentRepo()
	svc := service.NewPaymentService(repo, &mockAbacateGateway{checkoutStatus: "PAID"})

	p := &domain.Payment{TenantID: "tenant_1", TransactionID: "chk_123", Status: domain.PaymentStatusPending, APIVersion: "2"}
	_ = repo.Create(context.Background(), p)

	updated, err := svc.GetPaymentStatus(context.Background(), "tenant_1", p.ID)
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if updated.Status != domain.PaymentStatusPaid {
		t.Errorf("expected status PAID, got %s", updated.Status)
	}
}

func TestPaymentService_CancelPayment(t *testing.T) {
	repo := newMockPaymentRepo()
	svc := service.NewPaymentService(repo, &mockAbacateGateway{})

	p := &domain.Payment{TenantID: "tenant_1", TransactionID: "chk_123", Status: domain.PaymentStatusPending, APIVersion: "2"}
	_ = repo.Create(context.Background(), p)

	if err := svc.CancelPayment(context.Background(), "tenant_1", p.ID); err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if p.Status != domain.PaymentStatusCanceled {
		t.Errorf("expected status CANCELLED, got %s", p.Status)
	}
}

func TestPaymentService_MarkPaidByCheckoutID(t *testing.T) {
	repo := newMockPaymentRepo()
	svc := service.NewPaymentService(repo, &mockAbacateGateway{})

	p := &domain.Payment{TenantID: "tenant_1", TransactionID: "chk_123", Status: domain.PaymentStatusPending, APIVersion: "2"}
	_ = repo.Create(context.Background(), p)

	if err := svc.MarkPaidByCheckoutID(context.Background(), "chk_123"); err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if p.Status != domain.PaymentStatusPaid {
		t.Errorf("expected status PAID, got %s", p.Status)
	}

	// An unknown checkout id is acknowledged without error.
	if err := svc.MarkPaidByCheckoutID(context.Background(), "chk_unknown"); err != nil {
		t.Errorf("expected nil for unknown checkout, got %v", err)
	}
}
