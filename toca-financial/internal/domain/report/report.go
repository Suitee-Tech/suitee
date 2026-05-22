// Package report holds the value types for the consolidated financial report.
// All monetary values are in cents.
package report

import "time"

// StatusBucket aggregates rows of one status: a count and a cents total.
type StatusBucket struct {
	Status     string `json:"status"`
	Count      int    `json:"count"`
	TotalCents int64  `json:"total_cents"`
}

// KindStatusBucket aggregates rows by (kind, status).
type KindStatusBucket struct {
	Kind       string `json:"kind"`
	Status     string `json:"status"`
	Count      int    `json:"count"`
	TotalCents int64  `json:"total_cents"`
}

// DelinquencySnapshot summarises overdue receivables as of now.
type DelinquencySnapshot struct {
	OverdueCount       int     `json:"overdue_count"`
	OverdueTotalCents  int64   `json:"overdue_total_cents"`
	AverageDaysOverdue float64 `json:"average_days_overdue"`
}

// Section is one report area broken down by status, with a grand total.
type Section struct {
	ByStatus   []StatusBucket `json:"by_status"`
	TotalCents int64          `json:"total_cents"`
}

// DistributionSection breaks distributions down by (kind, status).
type DistributionSection struct {
	ByKindStatus []KindStatusBucket `json:"by_kind_status"`
	TotalCents   int64              `json:"total_cents"`
}

// FinancialSummary is the tenant-scoped consolidated financial report.
type FinancialSummary struct {
	TenantID    string     `json:"tenant_id"`
	GeneratedAt time.Time  `json:"generated_at"`
	From        *time.Time `json:"from,omitempty"`
	To          *time.Time `json:"to,omitempty"`

	Receivables   Section             `json:"receivables"`   // financial.charges
	Withdrawals   Section             `json:"withdrawals"`   // financial.withdrawals
	Distributions DistributionSection `json:"distributions"` // financial.distributions
	Delinquency   DelinquencySnapshot `json:"delinquency"`
}
