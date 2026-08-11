package repositories

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/report"
)

type reconciliationPostgresRepository struct {
	db *database.PostgresDB
}

func NewReconciliationPostgresRepository(db *database.PostgresDB) *reconciliationPostgresRepository {
	return &reconciliationPostgresRepository{db: db}
}

// Run executa todas as verificações de reconciliação contra o banco
// e retorna um relatório dry-run com todos os findings categorizados.
// Nenhuma modificação de dados é feita — é puramente leitura.
func (r *reconciliationPostgresRepository) Run(ctx context.Context, tenantID string) (*report.ReconciliationReport, error) {
	rep := &report.ReconciliationReport{
		TenantID:    tenantID,
		GeneratedAt: time.Now().UTC(),
		DryRun:      true,
	}

	checks := []struct {
		name string
		run  func(context.Context, string, *report.ReconciliationReport) error
	}{
		{"duplicates", r.findDuplicates},
		{"orphans", r.findOrphans},
		{"allocation gaps", r.findAllocationGaps},
		{"consistency", r.findConsistencyIssues},
	}
	for _, check := range checks {
		if err := check.run(ctx, tenantID, rep); err != nil {
			return nil, fmt.Errorf("reconciliation %s: %w", check.name, err)
		}
	}

	finalizeReconciliationSummary(rep)
	return rep, nil
}

func finalizeReconciliationSummary(rep *report.ReconciliationReport) {
	rep.Summary.TotalFindings = len(rep.Findings)
	rep.Summary.Errors = 0
	rep.Summary.Warnings = 0
	for _, finding := range rep.Findings {
		switch finding.Severity {
		case "ERROR":
			rep.Summary.Errors++
		case "WARN":
			rep.Summary.Warnings++
		}
	}
}

// ── Duplicates ─────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findDuplicates(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	tables := []struct {
		name       string
		entityType string
	}{
		{"financial.commissions", "Commission"},
		{"financial.transactions", "Transaction"},
		{"financial.charges", "Charge"},
		{"financial.payout_orders", "PayoutOrder"},
	}

	for _, t := range tables {
		query := fmt.Sprintf(`
			SELECT (metadata->>'source_event_id'), COUNT(1)
			FROM %s
			WHERE tenant_id = $1
			  AND deleted_at IS NULL
			  AND (metadata->>'source_event_id') IS NOT NULL
			GROUP BY (metadata->>'source_event_id')
			HAVING COUNT(1) > 1
			LIMIT 100`, t.name)

		rows, err := r.db.QueryContext(ctx, query, tenantID)
		if err != nil {
			return fmt.Errorf("query duplicate %s: %w", t.entityType, err)
		}

		for rows.Next() {
			var sourceEventID string
			var count int64
			if err := rows.Scan(&sourceEventID, &count); err != nil {
				_ = rows.Close()
				return fmt.Errorf("scan duplicate %s: %w", t.entityType, err)
			}
			rep.Findings = append(rep.Findings, report.ReconciliationFinding{
				Severity:   "ERROR",
				Category:   "duplicate",
				EntityType: t.entityType,
				EntityID:   sourceEventID,
				Reference:  fmt.Sprintf("%d occurrences", count),
				Message:    fmt.Sprintf("%s com source_event_id duplicado: %d registros", t.entityType, count),
			})
			rep.Summary.Duplicates++
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return fmt.Errorf("iterate duplicate %s: %w", t.entityType, err)
		}
		if err := rows.Close(); err != nil {
			return fmt.Errorf("close duplicate %s rows: %w", t.entityType, err)
		}
	}
	return nil
}

// ── Orphans ────────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findOrphans(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	// Commission sem Transaction correspondente (mesmo plan_hash + contract_id)
	if err := r.findCommissionWithoutTransaction(ctx, tenantID, rep); err != nil {
		return err
	}

	// Transaction comissao sem Commission correspondente
	if err := r.findTransactionWithoutCommission(ctx, tenantID, rep); err != nil {
		return err
	}

	// PayoutOrder (broker) sem Commission vinculada via payout_order_id
	return r.findPayoutWithoutCommission(ctx, tenantID, rep)
}

func (r *reconciliationPostgresRepository) findCommissionWithoutTransaction(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	query := `
		SELECT c.id
		FROM financial.commissions c
		WHERE c.tenant_id = $1
		  AND c.deleted_at IS NULL
		  AND (c.metadata->>'plan_hash') IS NOT NULL
		  AND NOT EXISTS (
			SELECT 1 FROM financial.transactions t
			WHERE t.tenant_id = c.tenant_id
			  AND t.deleted_at IS NULL
			  AND (t.metadata->>'plan_hash') = (c.metadata->>'plan_hash')
			  AND (t.metadata->>'broker_id') = (c.metadata->>'broker_id')
			  AND (t.metadata->>'role') = (c.metadata->>'role')
		  )
		LIMIT 100`

	rows, err := r.db.QueryContext(ctx, query, tenantID)
	if err != nil {
		return fmt.Errorf("query commission without transaction: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return fmt.Errorf("scan commission without transaction: %w", err)
		}
		rep.Findings = append(rep.Findings, report.ReconciliationFinding{
			Severity:   "WARN",
			Category:   "orphan",
			EntityType: "Commission",
			EntityID:   id,
			Message:    "Commission sem Transaction correspondente (plan_hash + broker_id + role)",
		})
		rep.Summary.Orphans++
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate commission without transaction: %w", err)
	}
	return nil
}

func (r *reconciliationPostgresRepository) findTransactionWithoutCommission(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	query := `
		SELECT t.id
		FROM financial.transactions t
		WHERE t.tenant_id = $1
		  AND t.deleted_at IS NULL
		  AND (t.metadata->>'type') = 'comissao'
		  AND (t.metadata->>'plan_hash') IS NOT NULL
		  AND NOT EXISTS (
			SELECT 1 FROM financial.commissions c
			WHERE c.tenant_id = t.tenant_id
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'plan_hash') = (t.metadata->>'plan_hash')
			  AND (c.metadata->>'broker_id') = (t.metadata->>'broker_id')
			  AND (c.metadata->>'role') = (t.metadata->>'role')
		  )
		LIMIT 100`

	rows, err := r.db.QueryContext(ctx, query, tenantID)
	if err != nil {
		return fmt.Errorf("query transaction without commission: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return fmt.Errorf("scan transaction without commission: %w", err)
		}
		rep.Findings = append(rep.Findings, report.ReconciliationFinding{
			Severity:   "WARN",
			Category:   "orphan",
			EntityType: "Transaction",
			EntityID:   id,
			Message:    "Transaction comissao sem Commission correspondente (plan_hash + broker_id + role)",
		})
		rep.Summary.Orphans++
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate transaction without commission: %w", err)
	}
	return nil
}

func (r *reconciliationPostgresRepository) findPayoutWithoutCommission(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	query := `
		SELECT p.id
		FROM financial.payout_orders p
		WHERE p.tenant_id = $1
		  AND p.deleted_at IS NULL
		  AND (p.metadata->>'recipient_type') = 'broker'
		  AND (p.metadata->>'source_type') != 'royalty_settlement'
		  AND NOT EXISTS (
			SELECT 1 FROM financial.commissions c
			WHERE c.tenant_id = p.tenant_id
			  AND c.deleted_at IS NULL
			  AND (c.metadata->>'payout_order_id') = p.id::text
		  )
		LIMIT 100`

	rows, err := r.db.QueryContext(ctx, query, tenantID)
	if err != nil {
		return fmt.Errorf("query payout without commission: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return fmt.Errorf("scan payout without commission: %w", err)
		}
		rep.Findings = append(rep.Findings, report.ReconciliationFinding{
			Severity:   "ERROR",
			Category:   "orphan",
			EntityType: "PayoutOrder",
			EntityID:   id,
			Message:    "PayoutOrder (broker) sem Commission vinculada via payout_order_id",
		})
		rep.Summary.Orphans++
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate payout without commission: %w", err)
	}
	return nil
}

// ── Allocation Gaps ────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findAllocationGaps(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	// Para cada contract_id com commissions, compara a soma dos amounts
	// das commissions com a soma das transactions de comissão.
	// Excess: transactions > commissions  |  Suballoc: transactions < commissions
	query := `
		WITH comm_sums AS (
			SELECT
				(metadata->>'contract_id') AS contract_id,
				SUM((metadata->>'amount')::numeric)::float8 AS total_commission
			FROM financial.commissions
			WHERE tenant_id = $1 AND deleted_at IS NULL
			  AND (metadata->>'contract_id') IS NOT NULL
			GROUP BY (metadata->>'contract_id')
		),
		tx_sums AS (
			SELECT
				(metadata->>'contract_id') AS contract_id,
				SUM((metadata->>'value')::numeric)::float8 AS total_ledger
			FROM financial.transactions
			WHERE tenant_id = $1 AND deleted_at IS NULL
			  AND (metadata->>'type') = 'comissao'
			  AND (metadata->>'contract_id') IS NOT NULL
			GROUP BY (metadata->>'contract_id')
		)
		SELECT
			COALESCE(c.contract_id, t.contract_id),
			COALESCE(c.total_commission, 0),
			COALESCE(t.total_ledger, 0)
		FROM comm_sums c
		FULL OUTER JOIN tx_sums t ON c.contract_id = t.contract_id
		WHERE ABS(COALESCE(c.total_commission, 0) - COALESCE(t.total_ledger, 0)) > 0.02
		ORDER BY ABS(COALESCE(c.total_commission, 0) - COALESCE(t.total_ledger, 0)) DESC
		LIMIT 100`

	rows, err := r.db.QueryContext(ctx, query, tenantID)
	if err != nil {
		return fmt.Errorf("query allocation gaps: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var contractID string
		var commTotal, txTotal float64
		if err := rows.Scan(&contractID, &commTotal, &txTotal); err != nil {
			return fmt.Errorf("scan allocation gaps: %w", err)
		}

		diff := txTotal - commTotal
		category := "suballoc"
		severity := "WARN"
		if diff > 0 {
			category = "excess"
			severity = "ERROR"
		}

		rep.Findings = append(rep.Findings, report.ReconciliationFinding{
			Severity:   severity,
			Category:   category,
			EntityType: "Contract",
			EntityID:   contractID,
			Reference:  fmt.Sprintf("ledger=%.2f commission=%.2f diff=%.2f", txTotal, commTotal, diff),
			Message:    fmt.Sprintf("Contract %s: divergência entre ledger (%.2f) e commissions (%.2f)", contractID, txTotal, commTotal),
		})

		if category == "excess" {
			rep.Summary.ExcessAlloc++
		} else {
			rep.Summary.SubAlloc++
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate allocation gaps: %w", err)
	}
	return nil
}

// ── Consistency ────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findConsistencyIssues(ctx context.Context, tenantID string, rep *report.ReconciliationReport) error {
	// Commission.status inconsistente com payout_order.status vinculado.
	// Se payout_order está PAID mas commission ainda está PENDING, indica
	// falha no cascade de status.
	query := `
		SELECT c.id, (c.metadata->>'status'), (p.metadata->>'status')
		FROM financial.commissions c
		JOIN financial.payout_orders p
		  ON p.tenant_id = c.tenant_id
		 AND p.deleted_at IS NULL
		 AND (c.metadata->>'payout_order_id') = p.id::text
		WHERE c.tenant_id = $1
		  AND c.deleted_at IS NULL
		  AND (p.metadata->>'status') IN ('PAID', 'CANCELLED')
		  AND (c.metadata->>'status') NOT IN ('PAID', 'CANCELLED')
		LIMIT 100`

	rows, err := r.db.QueryContext(ctx, query, tenantID)
	if err != nil {
		return fmt.Errorf("query consistency issues: %w", err)
	}
	defer rows.Close()

	for rows.Next() {
		var id, commStatus, payoutStatus string
		if err := rows.Scan(&id, &commStatus, &payoutStatus); err != nil {
			return fmt.Errorf("scan consistency issues: %w", err)
		}
		rep.Findings = append(rep.Findings, report.ReconciliationFinding{
			Severity:   "ERROR",
			Category:   "consistency",
			EntityType: "Commission",
			EntityID:   id,
			Reference:  fmt.Sprintf("payout=%s commission=%s", payoutStatus, commStatus),
			Message:    fmt.Sprintf("Status cascade quebrado: payout_order %s mas commission ainda %s", payoutStatus, commStatus),
		})
		rep.Summary.Consistency++
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate consistency issues: %w", err)
	}
	return nil
}
