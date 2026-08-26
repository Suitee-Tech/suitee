package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/journal"
	"github.com/oginoino/toca/toca-financial/internal/domain/managed_bill"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

type ownerStatementTransferRepo struct {
	items  []*transfer.OwnerTransfer
	filter transfer.SearchFilter
}

func (r *ownerStatementTransferRepo) Create(context.Context, *transfer.OwnerTransfer) error {
	return nil
}
func (r *ownerStatementTransferRepo) GetByID(context.Context, string, string) (*transfer.OwnerTransfer, error) {
	return nil, nil
}
func (r *ownerStatementTransferRepo) GetByContractMonth(context.Context, string, string, string) (*transfer.OwnerTransfer, error) {
	return nil, nil
}
func (r *ownerStatementTransferRepo) Update(context.Context, *transfer.OwnerTransfer) error {
	return nil
}
func (r *ownerStatementTransferRepo) List(context.Context, string, string, string, string, string, int64, int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (r *ownerStatementTransferRepo) ListByOwnerLeadIDs(context.Context, string, []string, transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (r *ownerStatementTransferRepo) UpdateStatus(context.Context, string, string, transfer.Status) error {
	return nil
}
func (r *ownerStatementTransferRepo) Search(_ context.Context, _ string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	r.filter = filter
	return r.items, int64(len(r.items)), nil
}

func TestOwnerStatementAggregatesOnlyAuthoritativeOwnerBalances(t *testing.T) {
	balance, err := transfer.NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	repo := &ownerStatementTransferRepo{items: []*transfer.OwnerTransfer{
		{OwnerID: "owner-1", ReferenceMonth: "2026-08", GrossRent: 5000, AdminFeeAmount: 400, NetAmount: 4600, OwnerBalance: &balance},
		// Legacy transfer remains in ordinary totals but must not be guessed into
		// the allocation-aware owner-balance summary.
		{OwnerID: "owner-1", ReferenceMonth: "2026-08", GrossRent: 1000, AdminFeeAmount: 100, NetAmount: 900},
	}}
	statement, err := NewOwnerStatementService(repo, nil, nil).GenerateMonthly(context.Background(), "tenant-1", "owner-1", 2026, 8)
	if err != nil {
		t.Fatal(err)
	}
	if repo.filter.OwnerID != "owner-1" || repo.filter.ReferenceMonth != "2026-08" {
		t.Fatalf("unexpected repository filter: %+v", repo.filter)
	}
	if statement.GrossRent != 6000 || statement.AdminFeeAmount != 500 || statement.NetAmount != 5500 {
		t.Fatalf("legacy transfer totals changed: %+v", statement)
	}
	if statement.OwnerBalanceTotal != 5600 || statement.ReservedAmount != 1000 || statement.BlockedAmount != 0 || statement.AvailableAmount != 4600 || statement.BalanceCoveredCount != 1 {
		t.Fatalf("owner balance summary = %+v", statement)
	}
}

type ownerStatementManagedBillRepo struct {
	items  []*managed_bill.ManagedBill
	filter managed_bill.Filter
}

func (r *ownerStatementManagedBillRepo) Create(context.Context, *managed_bill.ManagedBill) error {
	return nil
}
func (r *ownerStatementManagedBillRepo) GetByID(context.Context, string, string) (*managed_bill.ManagedBill, error) {
	return nil, nil
}
func (r *ownerStatementManagedBillRepo) GetBySourceKey(context.Context, string, string) (*managed_bill.ManagedBill, error) {
	return nil, nil
}
func (r *ownerStatementManagedBillRepo) SumActiveReservedCentsByTransfer(context.Context, string, string) (int64, error) {
	return 0, nil
}
func (r *ownerStatementManagedBillRepo) UpdateIfVersion(context.Context, *managed_bill.ManagedBill, int64) (bool, error) {
	return false, nil
}
func (r *ownerStatementManagedBillRepo) List(_ context.Context, _ string, filter managed_bill.Filter) ([]*managed_bill.ManagedBill, int64, error) {
	r.filter = filter
	return r.items, int64(len(r.items)), nil
}

type ownerStatementJournalRepo struct {
	items       []*journal.Entry
	listFilter  struct {
		TenantID   string
		ContractID string
	}
}

func (r *ownerStatementJournalRepo) Create(context.Context, *journal.Entry) error {
	return nil
}
func (r *ownerStatementJournalRepo) GetByID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (r *ownerStatementJournalRepo) GetBySourceEventID(context.Context, string, string) (*journal.Entry, error) {
	return nil, nil
}
func (r *ownerStatementJournalRepo) UpdateStatus(context.Context, *journal.Entry, time.Time) (bool, error) {
	return false, nil
}
func (r *ownerStatementJournalRepo) List(ctx context.Context, tenantID, contractID string, limit, offset int64) ([]*journal.Entry, int64, error) {
	r.listFilter.TenantID = tenantID
	r.listFilter.ContractID = contractID
	return r.items, int64(len(r.items)), nil
}
func (r *ownerStatementJournalRepo) AccountBalance(context.Context, string, journal.Account) (int64, error) {
	return 0, nil
}

func TestOwnerStatementIncludesManagedBillsAndJournalTotals(t *testing.T) {
	balance, err := transfer.NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	due := time.Date(2026, 9, 10, 0, 0, 0, 0, time.UTC)
	mbRepo := &ownerStatementManagedBillRepo{items: []*managed_bill.ManagedBill{{
		ID: "mb-1", ContractID: "c-1", Component: "iptu", Creditor: "Prefeitura",
		Description: "IPTU 2026", AmountCents: 10000, DueDate: due,
		CompetenceMonth: "2026-08", Status: managed_bill.StatusReserved,
	}}}
	jRepo := &ownerStatementJournalRepo{items: []*journal.Entry{{
		Legs: []journal.Leg{
			{Account: journal.AccountRevenue, Direction: journal.Debit, AmountCents: 400000},
			{Account: journal.AccountOwnerPayable, Direction: journal.Credit, AmountCents: 360000},
			{Account: journal.AccountCash, Direction: journal.Debit, AmountCents: 400000},
		},
	}}}
	repo := &ownerStatementTransferRepo{items: []*transfer.OwnerTransfer{{
		ID: "t-1", OwnerID: "owner-1", ContractID: "c-1", ReferenceMonth: "2026-08",
		GrossRent: 5000, AdminFeeAmount: 400, NetAmount: 4600, OwnerBalance: &balance,
	}}}
	stmt, err := NewOwnerStatementService(repo, mbRepo, jRepo).GenerateMonthly(context.Background(), "tenant-1", "owner-1", 2026, 8)
	if err != nil {
		t.Fatal(err)
	}
	if mbRepo.filter.ContractID != "c-1" || mbRepo.filter.CompetenceMonth != "2026-08" {
		t.Fatalf("unexpected managed bill filter: %+v", mbRepo.filter)
	}
	if len(stmt.ManagedBills) != 1 || stmt.ManagedBills[0].ID != "mb-1" || stmt.ManagedBills[0].Status != "RESERVED" || stmt.ManagedBillsTotal != 100 {
		t.Fatalf("managed bills = %+v total=%v", stmt.ManagedBills, stmt.ManagedBillsTotal)
	}
	if jRepo.listFilter.ContractID != "c-1" {
		t.Fatalf("unexpected journal filter: %+v", jRepo.listFilter)
	}
	totals := stmt.JournalTotals
	if totals.Revenue != 4000 || totals.OwnerPayable != -3600 || totals.Cash != 4000 || totals.AccountsReceivable != 0 {
		t.Fatalf("journal totals = %+v", totals)
	}
}

func TestOwnerStatementLatestBalancePicksNewestRowWithSubledger(t *testing.T) {
	balance, err := transfer.NewOwnerBalance(560000, 100000, 0)
	if err != nil {
		t.Fatal(err)
	}
	latest := time.Date(2026, 9, 1, 12, 0, 0, 0, time.UTC)
	repo := &ownerStatementTransferRepo{items: []*transfer.OwnerTransfer{
		// Mais recente, mas sem subledger (rascunho): deve ser pulado.
		{ID: "t-2", OwnerID: "owner-1", ReferenceMonth: "2026-09", UpdatedAt: latest},
		{ID: "t-1", OwnerID: "owner-1", ReferenceMonth: "2026-08", OwnerBalance: &balance, UpdatedAt: latest.Add(-time.Hour)},
	}}
	summary, err := NewOwnerStatementService(repo, nil, nil).LatestBalance(context.Background(), "tenant-1", "owner-1")
	if err != nil {
		t.Fatal(err)
	}
	if !summary.HasBalance || summary.TransferID != "t-1" || summary.ReferenceMonth != "2026-08" {
		t.Fatalf("unexpected summary: %+v", summary)
	}
	if summary.TotalCents != 560000 || summary.ReservedCents != 100000 || summary.BlockedCents != 0 || summary.AvailableCents != 460000 {
		t.Fatalf("balance cents = %+v", summary)
	}
}

func TestOwnerStatementLatestBalanceWithoutSubledger(t *testing.T) {
	repo := &ownerStatementTransferRepo{items: []*transfer.OwnerTransfer{
		{ID: "t-1", OwnerID: "owner-1", ReferenceMonth: "2026-08"},
	}}
	summary, err := NewOwnerStatementService(repo, nil, nil).LatestBalance(context.Background(), "tenant-1", "owner-1")
	if err != nil {
		t.Fatal(err)
	}
	if summary.HasBalance {
		t.Fatalf("expected HasBalance=false, got %+v", summary)
	}
	if summary.TotalCents != 0 || summary.AvailableCents != 0 {
		t.Fatalf("expected zero balance, got %+v", summary)
	}
}
