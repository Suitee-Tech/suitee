package services

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental_charge_config"
	"github.com/oginoino/toca/toca-financial/internal/domain/transaction"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

func TestMulDivRemBig_LargeCentsNoOverflow(t *testing.T) {
	// 1_000_000_000_00 * 1_500_000_00 overflows int64 by ~1e9x.
	q, r := mulDivRemBig(1_000_000_000_00, 1_500_000_00, 2_000_000_00)
	if q != 750_000_000_00 || r != 0 {
		t.Fatalf("mulDivRemBig() = (%d, %d), want (75000000000, 0)", q, r)
	}
	qZero, rZero := mulDivRemBig(100, 200, 0)
	if qZero != 0 || rZero != 0 {
		t.Fatalf("mulDivRemBig(div=0) = (%d, %d), want (0, 0)", qZero, rZero)
	}
}

func TestBuildBundledLineItems_LargeAmountsNoOverflow(t *testing.T) {
	// R$ 100.000.000,00 each would overflow 32-bit or naive int64 intermediate products.
	const itemCents int64 = 10_000_000_000
	const chargeCents int64 = 10_000_000_000
	cfg := &rental_charge_config.RentalChargeConfig{
		ID:            "cfg-big",
		TenantID:      "t-big",
		ContractID:    "c-big",
		MonthlyAmount: chargeCents,
		BundledItems: []rental_charge_config.BundledItem{
			{Key: "condominio", Description: "Condomínio", AmountCents: itemCents, Enabled: true},
		},
	}
	items := buildBundledLineItems(cfg, chargeCents, chargeCents, 0)
	var gotCondominio int64
	for _, it := range items {
		if it.SourceID == "condominio" {
			gotCondominio = it.AmountCents
		}
	}
	if gotCondominio != itemCents {
		t.Fatalf("condominio scaled = %d, want %d", gotCondominio, itemCents)
	}
}

func TestRound2_NegativeAwayFromZero(t *testing.T) {
	if got := round2(-10.005); got != -10.01 {
		t.Fatalf("round2(-10.005) = %v, want -10.01", got)
	}
	if got := round2(10.005); got != 10.01 {
		t.Fatalf("round2(10.005) = %v, want 10.01", got)
	}
}

func TestNewPlainCashJournalEntry_NegativeCreditNoteFlipsLegs(t *testing.T) {
	tx := &transaction.Transaction{
		ID:       "tx-credit-note",
		TenantID: "t-1",
		Type:     transaction.TypeReceita,
		Value:    -150.25,
		Date:     time.Date(2026, 9, 10, 12, 0, 0, 0, time.UTC),
	}
	entry, err := newPlainCashJournalEntry(tx)
	if err != nil {
		t.Fatalf("newPlainCashJournalEntry() error = %v", err)
	}
	if len(entry.Legs) != 2 {
		t.Fatalf("legs len = %d, want 2", len(entry.Legs))
	}
	for _, leg := range entry.Legs {
		if leg.AmountCents != 15025 {
			t.Fatalf("leg %s amount = %d, want 15025", leg.Account, leg.AmountCents)
		}
	}
	if entry.Legs[0].Account != journal.AccountCash || entry.Legs[0].Direction != journal.Credit {
		t.Fatalf("leg[0] = (%s, %s), want (CASH, CREDIT) after credit-note flip", entry.Legs[0].Account, entry.Legs[0].Direction)
	}
	if entry.Legs[1].Account != journal.AccountRevenue || entry.Legs[1].Direction != journal.Debit {
		t.Fatalf("leg[1] = (%s, %s), want (REVENUE, DEBIT) after credit-note flip", entry.Legs[1].Account, entry.Legs[1].Direction)
	}

	txZero := &transaction.Transaction{ID: "tx-zero", Type: transaction.TypeReceita, Value: 0}
	if _, err := newPlainCashJournalEntry(txZero); err == nil {
		t.Fatal("expected error for zero value transaction")
	}
}

type wave2VersionedTransferRepo struct {
	*transferRepoMemoria
	conflict bool
}

func (r *wave2VersionedTransferRepo) UpdateIfVersion(_ context.Context, item *transfer.OwnerTransfer, _ time.Time) (bool, error) {
	if r.conflict {
		return false, nil
	}
	return true, r.Update(context.Background(), item)
}

func TestReleaseDelinquencyHold_CASConflictReturnsConcurrentError(t *testing.T) {
	tr := repasseDeTeste("tr-cas", "c-cas", 1500)
	if err := tr.HoldForDelinquency(100, "case-1", "acima do limiar", time.Now()); err != nil {
		t.Fatalf("HoldForDelinquency() error = %v", err)
	}
	repo := &wave2VersionedTransferRepo{
		transferRepoMemoria: &transferRepoMemoria{itens: []*transfer.OwnerTransfer{tr}},
		conflict:            true,
	}
	svc := NewTransferService(repo)
	if _, err := svc.ReleaseDelinquencyHold(context.Background(), "t-1", "tr-cas", "resolvido", "admin-1"); !errors.Is(err, transfer.ErrConcurrentModification) {
		t.Fatalf("ReleaseDelinquencyHold() error = %v, want ErrConcurrentModification", err)
	}
	if len(repo.updated) != 0 {
		t.Fatalf("expected 0 writes on CAS conflict, got %d", len(repo.updated))
	}
}
