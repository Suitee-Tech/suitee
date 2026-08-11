package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

type financialReportRepoStub struct {
	charges     []report.StatusBucket
	withdrawals []report.StatusBucket
	delinquency report.DelinquencySnapshot
}

func (s *financialReportRepoStub) ChargeTotals(context.Context, string, *time.Time, *time.Time) ([]report.StatusBucket, error) {
	return s.charges, nil
}

func (s *financialReportRepoStub) WithdrawalTotals(context.Context, string, *time.Time, *time.Time) ([]report.StatusBucket, error) {
	return s.withdrawals, nil
}

func (s *financialReportRepoStub) DelinquencyTotals(context.Context, string) (report.DelinquencySnapshot, error) {
	return s.delinquency, nil
}

func (*financialReportRepoStub) RevenueByType(context.Context, string, time.Time, time.Time) ([]report.CategoryBucket, error) {
	return nil, nil
}

func (*financialReportRepoStub) ExpenseByCategory(context.Context, string, time.Time, time.Time) ([]report.CategoryBucket, error) {
	return nil, nil
}

func (*financialReportRepoStub) CashFlowByDay(context.Context, string, time.Time, time.Time) ([]report.CashFlowEntry, error) {
	return nil, nil
}

func (*financialReportRepoStub) KpisSnapshot(context.Context, string) (report.KPIs, error) {
	return report.KPIs{}, nil
}

func TestFinancialReportSummaryTotalsOnlyOpenReceivableBalance(t *testing.T) {
	t.Parallel()
	repo := &financialReportRepoStub{
		charges: []report.StatusBucket{
			{Status: "PAID", TotalCents: 10000},
			{Status: "PENDING", TotalCents: 5000},
			{Status: "PARTIALLY_PAID", TotalCents: 3000},
			{Status: "CANCELLED", TotalCents: 2000},
		},
		withdrawals: []report.StatusBucket{
			{Status: "COMPLETED", TotalCents: 7000},
		},
	}

	got, err := NewFinancialReportService(repo).Summary(context.Background(), "tenant-1", nil, nil)
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if got.Receivables.TotalCents != 8000 {
		t.Fatalf("open receivables: got %d, want 8000", got.Receivables.TotalCents)
	}
	if got.Withdrawals.TotalCents != 7000 {
		t.Fatalf("withdrawals: got %d, want 7000", got.Withdrawals.TotalCents)
	}
}
