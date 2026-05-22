package service

import (
	"context"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

// FinancialReportRepository runs the aggregate queries behind the consolidated
// financial report.
type FinancialReportRepository interface {
	ChargeTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.StatusBucket, error)
	WithdrawalTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.StatusBucket, error)
	DistributionTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.KindStatusBucket, error)
	DelinquencyTotals(ctx context.Context, tenantID string) (report.DelinquencySnapshot, error)
}

// FinancialReportService composes the tenant-scoped consolidated financial
// report: receivables, withdrawals, distributions and delinquency.
type FinancialReportService struct {
	repo FinancialReportRepository
}

func NewFinancialReportService(repo FinancialReportRepository) *FinancialReportService {
	return &FinancialReportService{repo: repo}
}

// Summary builds the consolidated report. The optional from/to window is
// applied to charge due dates and to withdrawal/distribution creation dates;
// delinquency is always computed as of now.
func (s *FinancialReportService) Summary(ctx context.Context, tenantID string, from, to *time.Time) (*report.FinancialSummary, error) {
	charges, err := s.repo.ChargeTotals(ctx, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	withdrawals, err := s.repo.WithdrawalTotals(ctx, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	distributions, err := s.repo.DistributionTotals(ctx, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	delinquency, err := s.repo.DelinquencyTotals(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	return &report.FinancialSummary{
		TenantID:    tenantID,
		GeneratedAt: time.Now(),
		From:        from,
		To:          to,
		Receivables: report.Section{ByStatus: charges, TotalCents: sumStatusBuckets(charges)},
		Withdrawals: report.Section{ByStatus: withdrawals, TotalCents: sumStatusBuckets(withdrawals)},
		Distributions: report.DistributionSection{
			ByKindStatus: distributions,
			TotalCents:   sumKindStatusBuckets(distributions),
		},
		Delinquency: delinquency,
	}, nil
}

func sumStatusBuckets(b []report.StatusBucket) int64 {
	var total int64
	for _, x := range b {
		total += x.TotalCents
	}
	return total
}

func sumKindStatusBuckets(b []report.KindStatusBucket) int64 {
	var total int64
	for _, x := range b {
		total += x.TotalCents
	}
	return total
}
