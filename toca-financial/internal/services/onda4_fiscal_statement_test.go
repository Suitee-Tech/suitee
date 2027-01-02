package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/tax_obligation"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type stubTransferLister struct {
	items []*transfer.OwnerTransfer
}

func (s *stubTransferLister) List(_ context.Context, _, _, _, status, _ string, _, _ int64) ([]*transfer.OwnerTransfer, int64, error) {
	out := make([]*transfer.OwnerTransfer, 0, len(s.items))
	for _, it := range s.items {
		if status != "" && string(it.Status) != status {
			continue
		}
		out = append(out, it)
	}
	return out, int64(len(out)), nil
}

type stubInformeFiscalRepo struct {
	FiscalRepository
	created []*fiscal.Informe
}

func (r *stubInformeFiscalRepo) ListInformes(context.Context, string, int) ([]*fiscal.Informe, error) {
	return nil, nil
}
func (r *stubInformeFiscalRepo) CreateInforme(_ context.Context, inf *fiscal.Informe) error {
	r.created = append(r.created, inf)
	return nil
}
func (r *stubInformeFiscalRepo) SaveReport(context.Context, *fiscal.ReportHistory) error { return nil }

func TestFiscalGenerateInformes_CashBasisAndProcessedAtYear(t *testing.T) {
	dec2025 := time.Date(2025, 12, 28, 15, 0, 0, 0, time.UTC)
	jan2026 := time.Date(2026, 1, 5, 15, 0, 0, 0, time.UTC)
	trLister := &stubTransferLister{
		items: []*transfer.OwnerTransfer{
			{ID: "tr-pending", OwnerID: "owner-1", Status: transfer.StatusPending, ReferenceMonth: "2026-01", GrossRent: 5000, NetAmount: 4500},
			{ID: "tr-approved", OwnerID: "owner-1", Status: transfer.StatusApproved, ReferenceMonth: "2026-02", GrossRent: 5000, NetAmount: 4500},
			{ID: "tr-cancelled", OwnerID: "owner-1", Status: transfer.StatusCancelled, ReferenceMonth: "2026-03", GrossRent: 5000, NetAmount: 4500},
			{ID: "tr-prev-year", OwnerID: "owner-1", Status: transfer.StatusProcessed, ReferenceMonth: "2025-12", GrossRent: 2000, NetAmount: 1800, ProcessedAt: &dec2025},
			// Competence Dec/2025, PAID Jan/2026 -> MUST appear in 2026 Informe (cash basis)!
			{ID: "tr-cash-2026", OwnerID: "owner-1", Status: transfer.StatusProcessed, ReferenceMonth: "2025-12", SettlementType: "rent", GrossRent: 3000.10, AdminFeeAmount: 300.01, NetAmount: 2700.09, ProcessedAt: &jan2026},
		},
	}
	repo := &stubInformeFiscalRepo{}
	svc := NewFiscalService(repo).WithTransferLister(trLister)

	got, err := svc.GenerateInformes(context.Background(), "tenant-1", 2026)
	if err != nil {
		t.Fatalf("GenerateInformes: %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("expected 1 informe, got %d", len(got))
	}
	if got[0].TotalGross != 3000.10 || got[0].TotalAdminFee != 300.01 || got[0].TotalNet != 2700.09 {
		t.Fatalf("unexpected cash-basis totals: gross=%.2f admin=%.2f net=%.2f", got[0].TotalGross, got[0].TotalAdminFee, got[0].TotalNet)
	}
}

type stubStmtTransferRepo struct {
	transfer.RepositoryInterface
	items []*transfer.OwnerTransfer
}

func (r *stubStmtTransferRepo) Search(context.Context, string, transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return r.items, int64(len(r.items)), nil
}

type stubStmtBillRepo struct {
	managed_bill.Repository
	items []*managed_bill.ManagedBill
}

func (r *stubStmtBillRepo) List(context.Context, string, managed_bill.Filter) ([]*managed_bill.ManagedBill, int64, error) {
	return r.items, int64(len(r.items)), nil
}

type stubStmtJournalRepo struct {
	lastLimit  int64
	lastOffset int64
	entries    []*journal.Entry
}

func (r *stubStmtJournalRepo) Create(context.Context, *journal.Entry) error { return nil }
func (r *stubStmtJournalRepo) GetByID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (r *stubStmtJournalRepo) GetBySourceEventID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (r *stubStmtJournalRepo) UpdateStatus(context.Context, *journal.Entry, time.Time) (bool, error) {
	return true, nil
}
func (r *stubStmtJournalRepo) AccountBalance(context.Context, string, journal.Account) (int64, error) {
	return 0, nil
}
func (r *stubStmtJournalRepo) List(_ context.Context, _, _ string, limit, offset int64) ([]*journal.Entry, int64, error) {
	r.lastLimit = limit
	r.lastOffset = offset
	return r.entries, int64(len(r.entries)), nil
}

func TestOwnerStatementGenerateMonthly_FixesLimitCancelledAndPeriod(t *testing.T) {
	inMonth, _ := journal.New("tenant-1", "ctr-1", "Receita jan", time.Date(2027, 1, 10, 15, 0, 0, 0, time.UTC), []journal.Leg{
		{Account: journal.AccountCash, Direction: journal.Debit, AmountCents: 30000},
		{Account: journal.AccountRevenue, Direction: journal.Credit, AmountCents: 30000},
	})
	otherMonth, _ := journal.New("tenant-1", "ctr-1", "Receita dez", time.Date(2026, 12, 10, 15, 0, 0, 0, time.UTC), []journal.Leg{
		{Account: journal.AccountCash, Direction: journal.Debit, AmountCents: 99000},
		{Account: journal.AccountRevenue, Direction: journal.Credit, AmountCents: 99000},
	})
	jRepo := &stubStmtJournalRepo{entries: []*journal.Entry{inMonth, otherMonth}}
	tRepo := &stubStmtTransferRepo{items: []*transfer.OwnerTransfer{
		{ID: "tr-live", ContractID: "ctr-1", OwnerID: "o1", Status: transfer.StatusPending, ReferenceMonth: "2027-01", GrossRent: 3000, NetAmount: 2700},
		{ID: "tr-dead", ContractID: "ctr-1", OwnerID: "o1", Status: transfer.StatusCancelled, ReferenceMonth: "2027-01", GrossRent: 9999, NetAmount: 9999},
	}}
	bRepo := &stubStmtBillRepo{items: []*managed_bill.ManagedBill{
		{ID: "b-live", AmountCents: 50000, Status: managed_bill.StatusReserved},
		{ID: "b-dead", AmountCents: 75000, Status: managed_bill.StatusCancelled},
	}}
	svc := NewOwnerStatementService(tRepo, bRepo, jRepo)

	stmt, err := svc.GenerateMonthly(context.Background(), "tenant-1", "o1", 2027, 1)
	if err != nil {
		t.Fatalf("GenerateMonthly: %v", err)
	}
	if jRepo.lastLimit != 1000 || jRepo.lastOffset != 0 {
		t.Fatalf("journalRepo.List called with limit=%d offset=%d, want 1000/0", jRepo.lastLimit, jRepo.lastOffset)
	}
	if stmt.NetAmount != 2700 || len(stmt.Transfers) != 1 {
		t.Fatalf("expected cancelled transfer excluded, got count=%d net=%.2f", len(stmt.Transfers), stmt.NetAmount)
	}
	if stmt.ManagedBillsTotal != 500 {
		t.Fatalf("ManagedBillsTotal = %.2f, want 500 (exclude cancelled bill)", stmt.ManagedBillsTotal)
	}
	if stmt.JournalTotals.Cash != 300 {
		t.Fatalf("JournalTotals.Cash = %.2f, want 300 (only 2027-01 entries)", stmt.JournalTotals.Cash)
	}
}

func TestTaxObligationSettlementEntry_TagsCashFlowSource(t *testing.T) {
	svc := NewTaxObligationService(nil, nil)
	ob := &tax_obligation.Obligation{
		ID:          "ob-1",
		TenantID:    "tenant-1",
		Kind:        tax_obligation.KindISS,
		Competence:  "2027-01",
		AmountCents: 15000,
	}
	entry, err := svc.buildSettlementEntry(ob, "admin")
	if err != nil {
		t.Fatalf("buildSettlementEntry: %v", err)
	}
	if entry.CashFlowSource != "tax_obligation" {
		t.Fatalf("CashFlowSource = %q, want tax_obligation", entry.CashFlowSource)
	}
}
