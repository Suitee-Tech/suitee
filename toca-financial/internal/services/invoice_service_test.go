package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/invoice"
)

type mockInvoiceRepo struct {
	createErr            error
	getErr               error
	updateErr            error
	listErr              error
	inv                  *invoice.Invoice
	invoices             []*invoice.Invoice
	getTenantID          string
	getReferenceTenantID string
}

func (m *mockInvoiceRepo) Create(ctx context.Context, inv *invoice.Invoice) error {
	if m.createErr != nil {
		return m.createErr
	}
	m.inv = inv
	return nil
}
func (m *mockInvoiceRepo) GetByID(ctx context.Context, tenantID, id string) (*invoice.Invoice, error) {
	m.getTenantID = tenantID
	if m.inv != nil && m.inv.TenantID != tenantID {
		return nil, m.getErr
	}
	return m.inv, m.getErr
}
func (m *mockInvoiceRepo) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*invoice.Invoice, error) {
	return m.inv, m.getErr
}
func (m *mockInvoiceRepo) GetByReferenceID(ctx context.Context, tenantID, refID string) ([]*invoice.Invoice, error) {
	m.getReferenceTenantID = tenantID
	return m.invoices, m.getErr
}
func (m *mockInvoiceRepo) Update(ctx context.Context, inv *invoice.Invoice) error {
	m.inv = inv
	return m.updateErr
}
func (m *mockInvoiceRepo) List(ctx context.Context, tenantID string, status *invoice.Status, referenceID *string) ([]*invoice.Invoice, error) {
	return m.invoices, m.listErr
}
func (m *mockInvoiceRepo) Search(ctx context.Context, tenantID string, filter invoice.SearchFilter) ([]*invoice.Invoice, int64, error) {
	return m.invoices, int64(len(m.invoices)), m.listErr
}

func TestInvoiceService_Create(t *testing.T) {
	repo := &mockInvoiceRepo{}
	svc := NewInvoiceService(repo, nil)

	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		inv, err := svc.Create(ctx, "ref-1", "payer-1", 100.0, time.Now(), invoice.TypeRent, "tenant-1")
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if inv == nil {
			t.Fatal("expected invoice, got nil")
		}
		if inv.Status != invoice.StatusIssued {
			t.Errorf("expected status ISSUED, got %s", inv.Status)
		}
	})

	t.Run("invalid amount", func(t *testing.T) {
		_, err := svc.Create(ctx, "ref-1", "payer-1", 0, time.Now(), invoice.TypeRent, "tenant-1")
		if err == nil {
			t.Fatal("expected error for zero amount")
		}
	})
}

func TestInvoiceService_Pay(t *testing.T) {
	inv, _ := invoice.New("ref-1", "payer-1", 100.0, time.Now(), invoice.TypeRent, "tenant-1")
	repo := &mockInvoiceRepo{
		inv: inv,
	}
	svc := NewInvoiceService(repo, nil)

	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		res, err := svc.Pay(ctx, "tenant-1", inv.ID)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if res.Status != invoice.StatusPaid {
			t.Errorf("expected status PAID, got %s", res.Status)
		}
	})

	t.Run("already paid", func(t *testing.T) {
		_, err := svc.Pay(ctx, "tenant-1", inv.ID)
		if err == nil {
			t.Fatal("expected error for already paid invoice")
		}
	})

	t.Run("unauthorized tenant", func(t *testing.T) {
		inv.Status = invoice.StatusIssued // reset
		_, err := svc.Pay(ctx, "tenant-2", inv.ID)
		if err == nil {
			t.Fatal("expected error for unauthorized tenant")
		}
	})
}

func TestInvoiceService_GetByID(t *testing.T) {
	inv, _ := invoice.New("ref-1", "payer-1", 100.0, time.Now(), invoice.TypeRent, "tenant-1")
	repo := &mockInvoiceRepo{
		inv: inv,
	}
	svc := NewInvoiceService(repo, nil)

	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		res, err := svc.GetByID(ctx, "tenant-1", inv.ID)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if res.ID != inv.ID {
			t.Errorf("expected id %s, got %s", inv.ID, res.ID)
		}
		if repo.getTenantID != "tenant-1" {
			t.Errorf("repository tenant: got %q, want tenant-1", repo.getTenantID)
		}
	})

	t.Run("tenant scoped not found", func(t *testing.T) {
		_, err := svc.GetByID(ctx, "tenant-2", inv.ID)
		if err == nil {
			t.Fatal("expected foreign-tenant invoice to be hidden")
		}
		if repo.getTenantID != "tenant-2" {
			t.Errorf("repository tenant: got %q, want tenant-2", repo.getTenantID)
		}
	})

	t.Run("not found", func(t *testing.T) {
		repo.inv = nil
		_, err := svc.GetByID(ctx, "tenant-1", "invalid-id")
		if err == nil {
			t.Fatal("expected error for not found")
		}
		repo.inv = inv // reset
	})

	t.Run("db error", func(t *testing.T) {
		repo.getErr = errors.New("db error")
		_, err := svc.GetByID(ctx, "tenant-1", inv.ID)
		if err == nil {
			t.Fatal("expected db error")
		}
		repo.getErr = nil // reset
	})
}

func TestInvoiceService_GetByReferenceIDScopesTenant(t *testing.T) {
	t.Parallel()
	inv, _ := invoice.New("ref-1", "payer-1", 100.0, time.Now(), invoice.TypeRent, "tenant-1")
	repo := &mockInvoiceRepo{invoices: []*invoice.Invoice{inv}}
	svc := NewInvoiceService(repo, nil)

	got, err := svc.GetByReferenceID(context.Background(), "tenant-1", "ref-1")
	if err != nil {
		t.Fatalf("get by reference: %v", err)
	}
	if len(got) != 1 || got[0].ID != inv.ID {
		t.Fatalf("unexpected invoices: %#v", got)
	}
	if repo.getReferenceTenantID != "tenant-1" {
		t.Fatalf("repository tenant: got %q, want tenant-1", repo.getReferenceTenantID)
	}
}
