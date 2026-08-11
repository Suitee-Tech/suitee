package repositories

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

// Charge amounts are stored as reais in metadata. Reports expose cents and,
// for partially paid receivables, only the still-open balance.
const (
	chargeAmountCentsExpr      = `ROUND(COALESCE((metadata->>'total_amount')::numeric, 0) * 100)`
	chargePaidAmountCentsExpr  = `ROUND(COALESCE(NULLIF(metadata->>'paid_amount', '')::numeric, 0) * 100)`
	chargeOutstandingCentsExpr = `GREATEST(` + chargeAmountCentsExpr + ` - ` + chargePaidAmountCentsExpr + `, 0)`
	chargeBucketCentsExpr      = `CASE WHEN (metadata->>'status') = 'PARTIALLY_PAID' THEN ` + chargeOutstandingCentsExpr + ` ELSE ` + chargeAmountCentsExpr + ` END`

	// New charges keep every receipt in metadata.payments. The UNION fallback
	// preserves historical rows that only have paid_amount/paid_at.
	chargeReceiptLateralSQL = `
		CROSS JOIN LATERAL (
			SELECT COALESCE((payment->>'amount_cents')::bigint, 0) AS cents,
			       NULLIF(payment->>'paid_at', '')::timestamptz AS paid_at
			FROM jsonb_array_elements(
				CASE WHEN jsonb_typeof(c.metadata->'payments') = 'array'
				     THEN c.metadata->'payments' ELSE '[]'::jsonb END
			) AS payment
			UNION ALL
			SELECT ROUND(COALESCE(
			         NULLIF(c.metadata->>'paid_amount', '')::numeric,
			         (c.metadata->>'total_amount')::numeric,
			         0
			       ) * 100)::bigint AS cents,
			       NULLIF(c.metadata->>'paid_at', '')::timestamptz AS paid_at
			WHERE jsonb_array_length(
				CASE WHEN jsonb_typeof(c.metadata->'payments') = 'array'
				     THEN c.metadata->'payments' ELSE '[]'::jsonb END
			) = 0
		) AS receipt`

	// A receivable Transaction may mirror a Charge through the same
	// source_event_id. Realized reports count the Charge payment as the cash
	// source of truth and exclude that mirror, while retaining genuinely manual
	// transactions (including idempotent manual rows with no matching charge).
	unlinkedManualRevenuePredicate = `NOT EXISTS (
		SELECT 1
		FROM financial.charges linked_charge
		WHERE linked_charge.tenant_id = manual_tx.tenant_id
		  AND linked_charge.deleted_at IS NULL
		  AND NULLIF(manual_tx.metadata->>'source_event_id', '') IS NOT NULL
		  AND linked_charge.metadata->>'source_event_id' = manual_tx.metadata->>'source_event_id'
	)`
)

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
	}
	query := `
		SELECT COALESCE(metadata->>'status', ''),
		       COUNT(1),
		       COALESCE(SUM(` + chargeBucketCentsExpr + `), 0)::bigint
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

// DelinquencyTotals summarises overdue receivables as of now (status pending /
// overdue / partially-paid with a past due date).
func (r *financialReportPostgresRepository) DelinquencyTotals(ctx context.Context, tenantID string) (report.DelinquencySnapshot, error) {
	var snap report.DelinquencySnapshot
	err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1),
		       COALESCE(SUM(`+chargeBucketCentsExpr+`), 0)::bigint,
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

// RevenueByType agrega charges PAID + PARTIALLY_PAID por type
// (RENT/SALE/CONDOMINIO/IPTU/UTILITY/MAINTENANCE/OTHER). Filtra pelo
// paid_at do mesmo metadata — queremos receita realizada, não competência.
// Cada PaymentEntry é contabilizado na própria data; registros legados sem
// payments usam paid_amount/paid_at como fallback.
func (r *financialReportPostgresRepository) RevenueByType(ctx context.Context, tenantID string, from, to time.Time) ([]report.CategoryBucket, error) {
	// Charges PAID/PARTIALLY_PAID (realized revenue) UNION manual receita
	// transactions que foram dadas baixa (status Pago), para que ad-hoc
	// entradas avulsas contem no DRE/relatórios panorama.
	query := `
		SELECT type, COUNT(*)::bigint, COALESCE(SUM(cents), 0)::bigint
		FROM (
			SELECT COALESCE(c.metadata->>'type', 'OTHER') AS type,
			       receipt.cents
			FROM financial.charges c
			` + chargeReceiptLateralSQL + `
			WHERE c.tenant_id = $1
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'status') IN ('PAID', 'PARTIALLY_PAID')
			  AND receipt.paid_at BETWEEN $2 AND $3
			UNION ALL
			SELECT COALESCE(NULLIF(manual_tx.metadata->>'category', ''), 'RECEITA MANUAL') AS type,
			       ROUND(COALESCE((manual_tx.metadata->>'value')::numeric, 0) * 100) AS cents
			FROM financial.transactions manual_tx
			WHERE manual_tx.tenant_id = $1
			  AND manual_tx.deleted_at IS NULL
			  AND (manual_tx.metadata->>'type') = 'receita'
			  AND (manual_tx.metadata->>'status') IN ('PAID', 'Pago')
			  AND COALESCE(NULLIF(manual_tx.metadata->>'payment_date', '')::timestamptz, manual_tx.created_at) BETWEEN $2 AND $3
			  AND ` + unlinkedManualRevenuePredicate + `
		) u
		GROUP BY type
		ORDER BY type
	`
	return scanCategoryBuckets(ctx, r.db, query, []any{tenantID, from, to})
}

// ExpenseByCategory agrega transactions de saída (despesa, comissao,
// repasse) por category. Apenas saídas liquidadas entram no realizado, pela
// payment_date (created_at é fallback para registros legados).
func (r *financialReportPostgresRepository) ExpenseByCategory(ctx context.Context, tenantID string, from, to time.Time) ([]report.CategoryBucket, error) {
	query := `
		SELECT COALESCE(metadata->>'category', 'OUTROS') AS category,
		       COUNT(1),
		       COALESCE(SUM(ROUND(COALESCE((metadata->>'value')::numeric, 0) * 100)), 0)::bigint
		FROM financial.transactions
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'type') IN ('despesa', 'comissao', 'repasse')
		  AND (metadata->>'status') IN ('PAID', 'Pago')
		  AND COALESCE(NULLIF(metadata->>'payment_date', '')::timestamptz, created_at) BETWEEN $2 AND $3
		GROUP BY 1
		ORDER BY 1
	`
	return scanCategoryBuckets(ctx, r.db, query, []any{tenantID, from, to})
}

// CashFlowByDay devolve buckets diários (UTC) com inflow (charges PAID)
// e outflow (transfers PROCESSED + withdrawals COMPLETED). Granularidade
// week/month é responsabilidade do service (ele reagrega a série diária).
func (r *financialReportPostgresRepository) CashFlowByDay(ctx context.Context, tenantID string, from, to time.Time) ([]report.CashFlowEntry, error) {
	// CTE-friendly: três fontes uniformizadas como (day, kind, cents).
	query := `
		WITH inflows AS (
			SELECT DATE_TRUNC('day', receipt.paid_at) AS day,
			       receipt.cents
			FROM financial.charges c
			` + chargeReceiptLateralSQL + `
			WHERE c.tenant_id = $1
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'status') IN ('PAID', 'PARTIALLY_PAID')
			  AND receipt.paid_at BETWEEN $2 AND $3
		),
		outflows_transfers AS (
			SELECT DATE_TRUNC('day', COALESCE((metadata->>'processed_at')::timestamptz, created_at)) AS day,
			       ROUND(COALESCE((metadata->>'net_amount')::numeric, 0) * 100) AS cents
			FROM financial.transfers
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'status') IN ('PROCESSED','PAID','COMPLETED')
			  AND COALESCE((metadata->>'processed_at')::timestamptz, created_at) BETWEEN $2 AND $3
		),
		outflows_withdrawals AS (
			SELECT DATE_TRUNC('day', COALESCE((metadata->>'completed_at')::timestamptz, created_at)) AS day,
			       COALESCE((metadata->>'amount_cents')::bigint, 0) AS cents
			FROM financial.withdrawals
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'status') IN ('COMPLETED','PAID','DONE')
			  AND COALESCE((metadata->>'completed_at')::timestamptz, created_at) BETWEEN $2 AND $3
		),
		inflows_manual AS (
			SELECT DATE_TRUNC('day', COALESCE(NULLIF(manual_tx.metadata->>'payment_date', '')::timestamptz, manual_tx.created_at)) AS day,
			       ROUND(COALESCE((manual_tx.metadata->>'value')::numeric, 0) * 100) AS cents
			FROM financial.transactions manual_tx
			WHERE manual_tx.tenant_id = $1
			  AND manual_tx.deleted_at IS NULL
			  AND (manual_tx.metadata->>'type') = 'receita'
			  AND (manual_tx.metadata->>'status') IN ('PAID', 'Pago')
			  AND COALESCE(NULLIF(manual_tx.metadata->>'payment_date', '')::timestamptz, manual_tx.created_at) BETWEEN $2 AND $3
			  AND ` + unlinkedManualRevenuePredicate + `
		),
		outflows_manual AS (
			SELECT DATE_TRUNC('day', COALESCE(NULLIF(metadata->>'payment_date', '')::timestamptz, created_at)) AS day,
			       ROUND(COALESCE((metadata->>'value')::numeric, 0) * 100) AS cents
			FROM financial.transactions
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'type') = 'despesa'
			  AND (metadata->>'status') IN ('PAID', 'Pago')
			  AND COALESCE(NULLIF(metadata->>'payment_date', '')::timestamptz, created_at) BETWEEN $2 AND $3
		),
		all_days AS (
			SELECT day, SUM(cents)::bigint AS inflow, 0::bigint AS outflow FROM inflows GROUP BY day
			UNION ALL
			SELECT day, 0::bigint, SUM(cents)::bigint FROM outflows_transfers GROUP BY day
			UNION ALL
			SELECT day, 0::bigint, SUM(cents)::bigint FROM outflows_withdrawals GROUP BY day
			UNION ALL
			SELECT day, SUM(cents)::bigint, 0::bigint FROM inflows_manual GROUP BY day
			UNION ALL
			SELECT day, 0::bigint, SUM(cents)::bigint FROM outflows_manual GROUP BY day
		)
		SELECT day, SUM(inflow)::bigint, SUM(outflow)::bigint
		FROM all_days
		GROUP BY day
		ORDER BY day
	`
	rows, err := r.db.QueryContext(ctx, query, tenantID, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]report.CashFlowEntry, 0)
	for rows.Next() {
		var day time.Time
		var inflow, outflow int64
		if err := rows.Scan(&day, &inflow, &outflow); err != nil {
			return nil, err
		}
		out = append(out, report.CashFlowEntry{
			Period:       day.Format("2006-01-02"),
			InflowCents:  inflow,
			OutflowCents: outflow,
			NetCents:     inflow - outflow,
		})
	}
	return out, rows.Err()
}

// KpisSnapshot é uma query consolidada que devolve os 9 campos do
// report.KPIs em UMA round-trip. Vale a complexidade em vez de fazer N
// queries — KPIs é rota quente do dashboard.
func (r *financialReportPostgresRepository) KpisSnapshot(ctx context.Context, tenantID string) (report.KPIs, error) {
	now := time.Now().UTC()
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	last30 := now.AddDate(0, 0, -30)

	out := report.KPIs{TenantID: tenantID, GeneratedAt: now}

	// 1) Receita do mês: cada recebimento parcial na sua própria data.
	if err := r.db.QueryRowContext(ctx, `
			SELECT COALESCE(SUM(receipt.cents), 0)::bigint
			FROM financial.charges c
			`+chargeReceiptLateralSQL+`
			WHERE c.tenant_id = $1
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'status') IN ('PAID', 'PARTIALLY_PAID')
			  AND receipt.paid_at >= $2
		`, tenantID, monthStart).Scan(&out.RevenueMonthCents); err != nil {
		return out, err
	}

	// 2) Receita últimos 30d
	if err := r.db.QueryRowContext(ctx, `
			SELECT COALESCE(SUM(receipt.cents), 0)::bigint
			FROM financial.charges c
			`+chargeReceiptLateralSQL+`
			WHERE c.tenant_id = $1
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'status') IN ('PAID', 'PARTIALLY_PAID')
			  AND receipt.paid_at >= $2
		`, tenantID, last30).Scan(&out.RevenueLast30Cents); err != nil {
		return out, err
	}

	// 3) Receivable + Overdue. PARTIALLY_PAID contributes only the balance
	// still open (total_amount - paid_amount), never the original full amount.
	if err := r.db.QueryRowContext(ctx, `
			SELECT
			  COALESCE(SUM(CASE WHEN (metadata->>'status') IN ('PENDING','OVERDUE','PARTIALLY_PAID') THEN `+chargeBucketCentsExpr+` ELSE 0 END), 0)::bigint,
			  COALESCE(SUM(CASE WHEN (metadata->>'status') = 'OVERDUE' OR ((metadata->>'status') IN ('PENDING','PARTIALLY_PAID') AND (metadata->>'due_date')::timestamptz < NOW()) THEN `+chargeBucketCentsExpr+` ELSE 0 END), 0)::bigint,
		  COUNT(*) FILTER (WHERE (metadata->>'status') = 'OVERDUE' OR ((metadata->>'status') IN ('PENDING','PARTIALLY_PAID') AND (metadata->>'due_date')::timestamptz < NOW()))
		FROM financial.charges
		WHERE tenant_id = $1 AND deleted_at IS NULL
	`, tenantID).Scan(&out.ReceivableCents, &out.OverdueCents, &out.OverdueCount); err != nil {
		return out, err
	}

	// 4) DelinquencyPct: overdue / (overdue + paid_month). Evita div/0.
	denom := out.OverdueCents + out.RevenueMonthCents
	if denom > 0 {
		out.DelinquencyPct = float64(out.OverdueCents) / float64(denom) * 100
	}

	// 5) Average ticket: receita_mes / quantidade de recebimentos no mês.
	var paidCount int
	if err := r.db.QueryRowContext(ctx, `
			SELECT COUNT(1)
			FROM financial.charges c
			`+chargeReceiptLateralSQL+`
			WHERE c.tenant_id = $1
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'status') IN ('PAID', 'PARTIALLY_PAID')
			  AND receipt.paid_at >= $2
	`, tenantID, monthStart).Scan(&paidCount); err != nil {
		return out, err
	}
	if paidCount > 0 {
		out.AverageTicketCents = out.RevenueMonthCents / int64(paidCount)
	}

	// 6) Contratos ativos = rentals com status ACTIVE
	if err := r.db.QueryRowContext(ctx, `
		SELECT COUNT(1)
		FROM financial.rentals
		WHERE tenant_id = $1 AND deleted_at IS NULL
		  AND (metadata->>'status') = 'ACTIVE'
	`, tenantID).Scan(&out.ActiveContractCount); err != nil {
		// rentals table opcional — não derruba o snapshot
		out.ActiveContractCount = 0
	}

	// 7) Comissões pagas no mês (status canônico PAID + compat legado Pago).
	if err := r.db.QueryRowContext(ctx, `
		SELECT COALESCE(SUM(ROUND(COALESCE((metadata->>'value')::numeric, 0) * 100)), 0)::bigint
		FROM financial.transactions
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND (metadata->>'type') = 'comissao'
		  AND (metadata->>'status') IN ('PAID', 'Pago')
		  AND COALESCE(NULLIF(metadata->>'payment_date', '')::timestamptz, created_at) >= $2
	`, tenantID, monthStart).Scan(&out.CommissionPaidMonth); err != nil {
		out.CommissionPaidMonth = 0
	}

	return out, nil
}

func scanCategoryBuckets(ctx context.Context, db *database.PostgresDB, query string, args []any) ([]report.CategoryBucket, error) {
	rows, err := db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]report.CategoryBucket, 0)
	for rows.Next() {
		var b report.CategoryBucket
		if err := rows.Scan(&b.Category, &b.Count, &b.TotalCents); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
