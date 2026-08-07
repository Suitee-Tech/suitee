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

func (r *storingTxRepo) GetBySourceEventID(_ context.Context, tenantID, sourceEventID string) (*transaction.Transaction, error) {
	for _, t := range r.byID {
		if t.TenantID == tenantID && t.SourceEventID == sourceEventID {
			return t, nil
		}
	}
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
	if got.Status != transaction.StatusPaid {
		t.Fatalf("expected status PAID, got %s", got.Status)
	}
	if got.PaymentDate == nil || !got.PaymentDate.Equal(pd) {
		t.Fatalf("expected payment date %v, got %v", pd, got.PaymentDate)
	}
	if got.PaymentMethod != "PIX" {
		t.Fatalf("expected method PIX, got %s", got.PaymentMethod)
	}
	// Persisted, not just mutated on the returned copy.
	if repo.byID[entry.ID].Status != transaction.StatusPaid {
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

func TestSettleReceivableBySourceEventID_SettlesOnlyExactReceivable(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)

	receivable := transaction.New("contract-1", transaction.TypeReceita, "Parcela janeiro", 1000, time.Now(), "tenant-1")
	receivable.SourceEventID = "charge-source-1"
	otherReceivable := transaction.New("contract-1", transaction.TypeReceita, "Parcela fevereiro", 1000, time.Now(), "tenant-1")
	otherReceivable.SourceEventID = "charge-source-2"
	commission := transaction.New("contract-1", transaction.TypeComissao, "Comissão corretor", 60, time.Now(), "tenant-1")
	commission.SourceEventID = "commission-source-1"
	expense := transaction.New("contract-1", transaction.TypeDespesa, "Despesa do contrato", 25, time.Now(), "tenant-1")
	expense.SourceEventID = "expense-source-1"

	for _, tx := range []*transaction.Transaction{receivable, otherReceivable, commission, expense} {
		if err := repo.Create(context.Background(), tx); err != nil {
			t.Fatalf("create transaction: %v", err)
		}
	}

	paidAt := time.Date(2026, 8, 6, 12, 0, 0, 0, time.UTC)
	got, err := svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "charge-source-1", paidAt, "PIX")
	if err != nil {
		t.Fatalf("settle linked receivable: %v", err)
	}
	if got == nil || got.ID != receivable.ID {
		t.Fatalf("expected linked receivable %s, got %#v", receivable.ID, got)
	}
	if receivable.Status != transaction.StatusPaid {
		t.Fatalf("expected linked receivable PAID, got %s", receivable.Status)
	}
	if receivable.PaymentDate == nil || !receivable.PaymentDate.Equal(paidAt) {
		t.Fatalf("expected payment date %v, got %v", paidAt, receivable.PaymentDate)
	}
	if receivable.PaymentMethod != "PIX" {
		t.Fatalf("expected PIX, got %q", receivable.PaymentMethod)
	}

	for name, tx := range map[string]*transaction.Transaction{
		"other receivable": otherReceivable,
		"commission":       commission,
		"expense":          expense,
	} {
		if tx.Status != transaction.StatusPending {
			t.Errorf("%s must remain PENDING, got %s", name, tx.Status)
		}
	}
}

func TestSettleReceivableBySourceEventID_DoesNotSettleNonReceivableOrGuessByContract(t *testing.T) {
	repo := newStoringTxRepo()
	svc := NewTransactionService(repo)
	commission := transaction.New("contract-1", transaction.TypeComissao, "Comissão corretor", 60, time.Now(), "tenant-1")
	commission.SourceEventID = "shared-source"
	if err := repo.Create(context.Background(), commission); err != nil {
		t.Fatalf("create commission: %v", err)
	}

	got, err := svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "shared-source", time.Now(), "PIX")
	if err != nil {
		t.Fatalf("non-receivable link should be a safe no-op: %v", err)
	}
	if got != nil {
		t.Fatalf("expected no settled transaction, got %#v", got)
	}
	if commission.Status != transaction.StatusPending {
		t.Fatalf("commission must remain PENDING, got %s", commission.Status)
	}

	got, err = svc.SettleReceivableBySourceEventID(context.Background(), "tenant-1", "contract-1", "", time.Now(), "PIX")
	if err != nil {
		t.Fatalf("missing link should be a safe no-op: %v", err)
	}
	if got != nil {
		t.Fatalf("expected no contract-wide fallback, got %#v", got)
	}
}
