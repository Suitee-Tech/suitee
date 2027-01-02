package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
)

type stubJournalRepo struct {
	balances map[journal.Account]int64
}

func (s *stubJournalRepo) Create(context.Context, *journal.Entry) error { return nil }
func (s *stubJournalRepo) GetByID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (s *stubJournalRepo) GetBySourceEventID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (s *stubJournalRepo) UpdateStatus(context.Context, *journal.Entry, time.Time) (bool, error) {
	return true, nil
}
func (s *stubJournalRepo) List(context.Context, string, string, int64, int64) ([]*journal.Entry, int64, error) {
	return nil, 0, nil
}
func (s *stubJournalRepo) AccountBalance(_ context.Context, _ string, account journal.Account) (int64, error) {
	return s.balances[account], nil
}

func TestWithdrawalAvailableEquity_ExcludesDepositAndInsurerPayable(t *testing.T) {
	// Cash: R$ 5.000, Revenue: R$ 5.000, Custody liabilities:
	// deposit_payable R$ 1.500 (credit = -150000), insurer_payable R$ 1.120 (credit = -112000).
	// Free cash MUST be 500000 - 150000 - 112000 = 238000 (R$ 2.380,00).
	js := NewJournalService(&stubJournalRepo{
		balances: map[journal.Account]int64{
			journal.AccountCash:           500000,
			journal.AccountRevenue:        -500000,
			journal.AccountDepositPayable: -150000,
			journal.AccountInsurerPayable: -112000,
		},
	})
	svc := NewWithdrawalService(nil).WithJournalService(js)
	got, err := svc.availableEquity(context.Background(), "tenant-1")
	if err != nil {
		t.Fatalf("availableEquity: %v", err)
	}
	if got != 238000 {
		t.Fatalf("availableEquity = %d cents, want 238000 (must protect deposit_payable and insurer_payable)", got)
	}
}

func TestNewPlainCashJournalEntry_CaucaoDebitsDepositPayable(t *testing.T) {
	tx := transaction.New("ctr-1", transaction.TypeDespesa, "Acerto de caução — devolução R$ 1.500,00", 1500, time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC), "tenant-1")
	tx.Category = "Caução"

	entry, err := newPlainCashJournalEntry(tx)
	if err != nil {
		t.Fatalf("newPlainCashJournalEntry: %v", err)
	}
	if len(entry.Legs) != 2 {
		t.Fatalf("expected 2 legs, got %d", len(entry.Legs))
	}
	if entry.Legs[0].Account != journal.AccountDepositPayable || entry.Legs[0].Direction != journal.Debit || entry.Legs[0].AmountCents != 150000 {
		t.Fatalf("unexpected debit leg for Caução: %+v", entry.Legs[0])
	}
	if entry.Legs[1].Account != journal.AccountCash || entry.Legs[1].Direction != journal.Credit || entry.Legs[1].AmountCents != 150000 {
		t.Fatalf("unexpected credit leg for Caução: %+v", entry.Legs[1])
	}

	normal := transaction.New("ctr-1", transaction.TypeDespesa, "Material de escritório", 200, time.Date(2027, 1, 1, 12, 0, 0, 0, time.UTC), "tenant-1")
	normal.Category = "Operacional"
	normalEntry, err := newPlainCashJournalEntry(normal)
	if err != nil {
		t.Fatalf("normal newPlainCashJournalEntry: %v", err)
	}
	if normalEntry.Legs[0].Account != journal.AccountExpense {
		t.Fatalf("normal expense debit account = %s, want expense", normalEntry.Legs[0].Account)
	}
}
