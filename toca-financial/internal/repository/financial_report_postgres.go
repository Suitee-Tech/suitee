package repository

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

type financialReportPostgresRepository struct {
	db *database.PostgresDB
}

func NewFinancialReportPostgresRepository(db *database.PostgresDB) *financialReportPostgresRepository {
	return &financialReportPostgresRepository{db: db}
}

// chargeAmountCentsExpr normalises a charge's reais-float total_amount to cents
// so the whole report is denominated consistently.
const chargeAmountCentsExpr = `ROUND(COALESCE((metadata->>'total_amount')::numeric, 0) * 100)`

// ChargeTotals aggregates receivables (financial.charges) by status. The period
// filter, when given, is applied to the charge due date.
func (r *financialReportPostgresRepository) ChargeTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.StatusBucket, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if from != nil {
		where = append(where, fmt.Sprintf("(metadata->>'due_date')::timestamptz >= $%d", argN))
		args = append(args, *from)
		argN++
	}
	if to != nil {
		where = append(where, fmt.Sprintf("(metadata->>'due_date')::timestamptz <= $%d", argN))
		args = append(args, *to)
		argN++
	}
	query := `
		SELECT COALESCE(metadata->>'status', ''),
		       COUNT(1),
		       COALESCE(SUM(` + chargeAmountCentsExpr + `), 0)::bigint
		FROM financial.charges
		WHERE ` + strings.Join(where, " AND ") + `
		GROUP BY 1 ORDER BY 1`
	return scanStatusBuckets(ctx, r.db, query, args)
}

// WithdrawalTotals aggregates financial.withdrawals by status, filtered by
// creation date.
func (r *financialReportPostgresRepository) WithdrawalTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.StatusBucket, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if from != nil {
		where = append(where, fmt.Sprintf("created_at >= $%d", argN))
		args = append(args, *from)
		argN++
	}
	if to != nil {
		where = append(where, fmt.Sprintf("created_at <= $%d", argN))
		args = append(args, *to)
		argN++
	}
	query := `
		SELECT COALESCE(metadata->>'status', ''),
		       COUNT(1),
		       COALESCE(SUM((metadata->>'amount_cents')::bigint), 0)::bigint
		FROM financial.withdrawals
		WHERE ` + strings.Join(where, " AND ") + `
		GROUP BY 1 ORDER BY 1`
	return scanStatusBuckets(ctx, r.db, query, args)
}

// DistributionTotals aggregates financial.distributions by (kind, status),
// filtered by creation date.
func (r *financialReportPostgresRepository) DistributionTotals(ctx context.Context, tenantID string, from, to *time.Time) ([]report.KindStatusBucket, error) {
	where := []string{"tenant_id = $1", "deleted_at IS NULL"}
	args := []any{tenantID}
	argN := 2
	if from != nil {
		where = append(where, fmt.Sprintf("created_at >= $%d", argN))
		args = append(args, *from)
		argN++
	}
	if to != nil {
		where = append(where, fmt.Sprintf("created_at <= $%d", argN))
		args = append(args, *to)
		argN++
	}
	query := `
		SELECT COALESCE(metadata->>'kind', ''),
		       COALESCE(metadata->>'status', ''),
		       COUNT(1),
		       COALESCE(SUM((metadata->>'total_cents')::bigint), 0)::bigint
		FROM financial.distributions
		WHERE ` + strings.Join(where, " AND ") + `
		GROUP BY 1, 2 ORDER BY 1, 2`
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]report.KindStatusBucket, 0)
	for rows.Next() {
		var b report.KindStatusBucket
		if err := rows.Scan(&b.Kind, &b.Status, &b.Count, &b.TotalCents); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

// DelinquencyTotals summarises overdue receivables as of now (status pending /
// overdue / partially-paid with a past due date).
func (r *financialReportPostgresRepository) DelinquencyTotals(ctx context.Context, tenantID string) (report.DelinquencySnapshot, error) {
	var snap report.DelinquencySnapshot
	err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1),
		       COALESCE(SUM(`+chargeAmountCentsExpr+`), 0)::bigint,
		       COALESCE(AVG(GREATEST(0, DATE_PART('day', NOW() - (metadata->>'due_date')::timestamptz))), 0)::float8
		FROM financial.charges
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'status') IN ('OVERDUE', 'PENDING', 'PARTIALLY_PAID')
		  AND (metadata->>'due_date')::timestamptz < NOW()
	`, tenantID).Scan(&snap.OverdueCount, &snap.OverdueTotalCents, &snap.AverageDaysOverdue)
	if err != nil {
		return report.DelinquencySnapshot{}, err
	}
	return snap, nil
}

func scanStatusBuckets(ctx context.Context, db *database.PostgresDB, query string, args []any) ([]report.StatusBucket, error) {
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]report.StatusBucket, 0)
	for rows.Next() {
		var b report.StatusBucket
		if err := rows.Scan(&b.Status, &b.Count, &b.TotalCents); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
