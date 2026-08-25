package services

import (
	"context"
	"testing"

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
	statement, err := NewOwnerStatementService(repo).GenerateMonthly(context.Background(), "tenant-1", "owner-1", 2026, 8)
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
