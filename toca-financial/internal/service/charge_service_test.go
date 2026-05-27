package service

import (
	"github.com/oginoino/toca/pkg/domain/valueobjects"

	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

type mockChargeRepo struct {
	createErr  error
	getErr     error
	updateErr  error
	listErr    error
	ch         *charge.Charge
	charges    []*charge.Charge
	total      int64
	overdueErr error
}

func (m *mockChargeRepo) Create(ctx context.Context, c *charge.Charge) error {
	m.ch = c
	return m.createErr
}
func (m *mockChargeRepo) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	return m.ch, m.getErr
}
func (m *mockChargeRepo) GetBySourceEventID(ctx context.Context, tenantID, sourceEventID string) (*charge.Charge, error) {
	if m.ch != nil && m.ch.SourceEventID == sourceEventID {
		return m.ch, nil
	}
	return nil, nil
}
func (m *mockChargeRepo) Update(ctx context.Context, c *charge.Charge) error {
	m.ch = c
	return m.updateErr
}
func (m *mockChargeRepo) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return m.charges, m.total, m.listErr
}
func (m *mockChargeRepo) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return m.charges, m.total, m.listErr
}
func (m *mockChargeRepo) ListByLeadIDs(ctx context.Context, tenantID string, leadIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	return m.charges, m.total, m.listErr
}
func (m *mockChargeRepo) Search(ctx context.Context, tenantID string, filter charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return m.charges, m.total, m.listErr
}
func (m *mockChargeRepo) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return m.charges, m.overdueErr
}
func (m *mockChargeRepo) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	return nil
}
func (m *mockChargeRepo) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	return m.charges, nil
}
func (m *mockChargeRepo) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	return m.charges, nil
}
func (m *mockChargeRepo) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (m *mockChargeRepo) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	return nil, nil
}
func (m *mockChargeRepo) ListPendingNeedsReconcile(ctx context.Context, tenantID string, sinceMinutes int, batchLimit int64) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *mockChargeRepo) TouchReconciledAt(ctx context.Context, tenantID, chargeID string) error {
	return nil
}

func TestChargeService_Create(t *testing.T) {
	repo := &mockChargeRepo{}
	svc := NewChargeService(repo, nil, nil)
	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		ch, err := svc.Create(ctx, "c-1", "t-1", "o-1", "p-1", "tenant-1", charge.TypeRent, "desc", "2024-01", 1000.0, time.Now().Add(time.Hour*24))
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if ch == nil {
			t.Fatal("expected charge, got nil")
		}
		if ch.Status != charge.StatusPending {
			t.Errorf("expected PENDING status, got %s", ch.Status)
		}
	})

	t.Run("invalid amount", func(t *testing.T) {
		_, err := svc.Create(ctx, "c-1", "t-1", "o-1", "p-1", "tenant-1", charge.TypeRent, "desc", "2024-01", 0, time.Now())
		if err == nil {
			t.Fatal("expected error for zero amount")
		}
	})
}

func TestChargeService_GetByID(t *testing.T) {
	ch, _ := charge.New("c-1", "t-1", "o-1", "p-1", "tenant-1", charge.TypeRent, "desc", "2024-01", 1000.0, time.Now())
	repo := &mockChargeRepo{ch: ch}
	svc := NewChargeService(repo, nil, nil)
	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		res, err := svc.GetByID(ctx, "tenant-1", ch.ID)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if res.ID != ch.ID {
			t.Errorf("expected %s, got %s", ch.ID, res.ID)
		}
	})

	t.Run("not found", func(t *testing.T) {
		repo.ch = nil
		_, err := svc.GetByID(ctx, "tenant-1", "invalid")
		if err == nil {
			t.Fatal("expected error")
		}
		repo.ch = ch // reset
	})

	// Note: tenant isolation is now enforced at the repository layer (MongoDB query filter).
	// In production, GetByID with wrong tenantID returns "not found" from the DB.
}

func TestChargeService_Update(t *testing.T) {
	ch, _ := charge.New("c-1", "t-1", "o-1", "p-1", "tenant-1", charge.TypeRent, "desc", "2024-01", 1000.0, time.Now())
	repo := &mockChargeRepo{ch: ch}
	svc := NewChargeService(repo, nil, nil)
	ctx := context.Background()

	t.Run("success", func(t *testing.T) {
		ch.Amount = valueobjects.NewMoneyFromFloat(1500.0)
		err := svc.Update(ctx, ch)
		if err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
		if repo.ch.Amount.Float() != 1500.0 {
			t.Errorf("expected 1500.0, got %f", repo.ch.Amount.Float())
		}
	})

	t.Run("db error", func(t *testing.T) {
		repo.updateErr = errors.New("db error")
		err := svc.Update(ctx, ch)
		if err == nil {
			t.Fatal("expected error")
		}
		repo.updateErr = nil
	})
}
