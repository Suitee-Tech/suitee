package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

// storingTxRepo is a minimal in-memory transaction.RepositoryInterface that
// actually persists Update, so settlement assertions are observable.
type storingTxRepo struct {
	byID map[string]*transaction.Transaction
}

func newStoringTxRepo() *storingTxRepo {
	return &storingTxRepo{byID: map[string]*transaction.Transaction{}}
}

func (r *storingTxRepo) Create(_ context.Context, t *transaction.Transaction) error {
	r.byID[t.ID] = t
	return nil
}

func (r *storingTxRepo) GetByID(_ context.Context, id string) (*transaction.Transaction, error) {
	return r.byID[id], nil
}

func (r *storingTxRepo) GetBySourceEventID(_ context.Context, _, _ string) (*transaction.Transaction, error) {
	return nil, nil
}

func (r *storingTxRepo) Update(_ context.Context, t *transaction.Transaction) error {
	r.byID[t.ID] = t
	return nil
}

func (r *storingTxRepo) Delete(_ context.Context, id, _ string) error {
	delete(r.byID, id)
	return nil
}

func (r *storingTxRepo) List(_ context.Context, _, _ string, _, _ int64) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}

func (r *storingTxRepo) Search(_ context.Context, _ string, _ transaction.SearchFilter) ([]*transaction.Transaction, int64, error) {
	return nil, 0, nil
}

func TestTransactionCreate_AllowsContractlessManualEntry(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("", transaction.TypeReceita, "Recebimento avulso", 500, time.Now(), "tenant-1")
	if err := svc.Create(context.Background(), entry); err != nil {
		t.Fatalf("expected contract-less entry with description to be allowed, got: %v", err)
	}
}

func TestTransactionCreate_RejectsEmptyContractlessEntry(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("", transaction.TypeDespesa, "", 0, time.Now(), "tenant-1")
	entry.Category = ""
	if err := svc.Create(context.Background(), entry); err == nil {
		t.Fatal("expected error for contract-less entry without description or category")
	}
}

func TestTransactionSettle_MarksPago(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	_ = svc.Create(context.Background(), entry)

	pd := time.Date(2026, 6, 7, 0, 0, 0, 0, time.UTC)
	got, err := svc.Settle(context.Background(), entry.ID, "tenant-1", &pd, "PIX")
	if err != nil {
		t.Fatalf("settle failed: %v", err)
	}
	if got.Status != transaction.StatusPago {
		t.Fatalf("expected status Pago, got %s", got.Status)
	}
	if got.PaymentDate == nil || !got.PaymentDate.Equal(pd) {
		t.Fatalf("expected payment date %v, got %v", pd, got.PaymentDate)
	}
	if got.PaymentMethod != "PIX" {
		t.Fatalf("expected method PIX, got %s", got.PaymentMethod)
	}
	// Persisted, not just mutated on the returned copy.
	if repo.byID[entry.ID].Status != transaction.StatusPago {
		t.Fatal("expected settlement to persist via repo.Update")
	}
}

func TestTransactionSettle_TenantMismatchNotFound(t *testing.T) {
	svc := NewTransactionService(newStoringTxRepo())
	entry := transaction.New("contract-1", transaction.TypeReceita, "Aluguel", 1000, time.Now(), "tenant-1")
	_ = svc.Create(context.Background(), entry)

	if _, err := svc.Settle(context.Background(), entry.ID, "tenant-2", nil, ""); err == nil {
		t.Fatal("expected not found for tenant mismatch")
	}
}
