package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/toca-financial/internal/domain"
	"github.com/oginoino/toca/toca-financial/internal/service"
)

type MockPaymentRepo struct {
	payments map[string]*domain.Payment
	txIndex  map[string]string
}

func NewMockPaymentRepo() *MockPaymentRepo {
	return &MockPaymentRepo{
		payments: make(map[string]*domain.Payment),
		txIndex:  make(map[string]string),
	}
}

func (m *MockPaymentRepo) Create(ctx context.Context, payment *domain.Payment) error {
	if payment.ID == "" {
		payment.ID = uuid.New().String()
	}
	m.payments[payment.ID] = payment
	m.txIndex[payment.TransactionID] = payment.ID
	return nil
}

func (m *MockPaymentRepo) GetByID(ctx context.Context, tenantID string, id string) (*domain.Payment, error) {
	if p, ok := m.payments[id]; ok {
		return p, nil
	}
	return nil, errors.New("payment not found")
}

func (m *MockPaymentRepo) GetByTransactionID(ctx context.Context, tenantID, txID string) (*domain.Payment, error) {
	id, ok := m.txIndex[txID]
	if !ok {
		return nil, errors.New("payment not found")
	}
	return m.GetByID(ctx, tenantID, id)
}

func (m *MockPaymentRepo) FindByTransactionID(ctx context.Context, txID string) (*domain.Payment, error) {
	id, ok := m.txIndex[txID]
	if !ok {
		return nil, errors.New("payment not found")
	}
	p, ok := m.payments[id]
	if !ok {
		return nil, errors.New("payment not found")
	}
	return p, nil
}

func (m *MockPaymentRepo) UpdateStatus(ctx context.Context, tenantID, id string, status domain.PaymentStatus) error {
	if p, ok := m.payments[id]; ok {
		p.Status = status
		p.UpdatedAt = time.Now()
		return nil
	}
	return errors.New("payment not found")
}

type MockAbacatePay struct {
	statusResp *service.BillingStatusResponse
	createErr  error
	statusErr  error
	cancelErr  error
}

func (m *MockAbacatePay) CreateBilling(ctx context.Context, req service.CreateBillingRequest) (*service.CreateBillingResponse, error) {
	if m.createErr != nil {
		return nil, m.createErr
	}
	return &service.CreateBillingResponse{
		Data: struct {
			ID       string `json:"id"`
			PublicID string `json:"publicId"`
			URL      string `json:"url"`
			Status   string `json:"status"`
		}{
			ID:       "abacate_123",
			PublicID: "pub_123",
			URL:      "https://pay.abacate.com/123",
			Status:   "PENDING",
		},
	}, nil
}

func (m *MockAbacatePay) GetBillingStatus(ctx context.Context, billingID string) (*service.BillingStatusResponse, error) {
	if m.statusErr != nil {
		return nil, m.statusErr
	}
	return m.statusResp, nil
}

func (m *MockAbacatePay) CancelBilling(ctx context.Context, billingID string) error {
	return m.cancelErr
}

func TestPaymentService_CreatePayment(t *testing.T) {
	repo := NewMockPaymentRepo()
	gateway := &MockAbacatePay{}
	svc := service.NewPaymentService(repo, gateway)

	req := domain.CreatePaymentRequest{
		Amount:      1000,
		Method:      domain.PaymentMethodPix,
		Description: "Test Payment",
		Customer: domain.PaymentCustomer{
			Name:  "Test User",
			Email: "test@example.com",
			TaxID: "12345678901",
		},
	}

	payment, err := svc.CreatePayment(context.Background(), "tenant_1", req)
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if payment.TransactionID != "abacate_123" {
		t.Errorf("expected transaction ID abacate_123, got %s", payment.TransactionID)
	}
	if payment.Status != domain.PaymentStatusPending {
		t.Errorf("expected status PENDING, got %s", payment.Status)
	}
}

func TestPaymentService_GetPaymentStatus_Syncs(t *testing.T) {
	repo := NewMockPaymentRepo()
	gateway := &MockAbacatePay{
		statusResp: &service.BillingStatusResponse{
			Data: struct {
				ID     string `json:"id"`
				Status string `json:"status"`
				Amount int64  `json:"amount"`
			}{
				ID:     "abacate_123",
				Status: "PAID",
				Amount: 1000,
			},
		},
	}
	svc := service.NewPaymentService(repo, gateway)

	payment := &domain.Payment{
		TenantID:      "tenant_1",
		TransactionID: "abacate_123",
		Status:        domain.PaymentStatusPending,
	}
	_ = repo.Create(context.Background(), payment)
	id := payment.ID

	updated, err := svc.GetPaymentStatus(context.Background(), "tenant_1", id)
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	if updated.Status != domain.PaymentStatusPaid {
		t.Errorf("expected status PAID, got %s", updated.Status)
	}
}

func TestPaymentService_CancelPayment(t *testing.T) {
	repo := NewMockPaymentRepo()
	gateway := &MockAbacatePay{}
	svc := service.NewPaymentService(repo, gateway)

	payment := &domain.Payment{
		TenantID:      "tenant_1",
		TransactionID: "abacate_123",
		Status:        domain.PaymentStatusPending,
	}
	_ = repo.Create(context.Background(), payment)
	id := payment.ID

	err := svc.CancelPayment(context.Background(), "tenant_1", id)
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	updated, _ := repo.GetByID(context.Background(), "tenant_1", id)
	if updated.Status != domain.PaymentStatusCanceled {
		t.Errorf("expected status CANCELLED, got %s", updated.Status)
	}
}

func TestPaymentService_ProcessWebhook(t *testing.T) {
	repo := NewMockPaymentRepo()
	gateway := &MockAbacatePay{}
	svc := service.NewPaymentService(repo, gateway)

	payment := &domain.Payment{
		TenantID:      "tenant_1",
		TransactionID: "abacate_123",
		Status:        domain.PaymentStatusPending,
	}
	_ = repo.Create(context.Background(), payment)
	id := payment.ID

	payload := domain.WebhookPayload{
		Event: "billing.paid",
	}
	payload.Data.ID = "abacate_123"
	payload.Data.Status = "PAID"

	err := svc.ProcessWebhook(context.Background(), payload)
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	updated, _ := repo.GetByID(context.Background(), "tenant_1", id)
	if updated.Status != domain.PaymentStatusPaid {
		t.Errorf("expected status PAID, got %s", updated.Status)
	}
}
