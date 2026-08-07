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

	// Executa cada categoria de verificação; cada uma adiciona findings
	// ao report e atualiza o summary.
	r.findDuplicates(ctx, tenantID, rep)
	r.findOrphans(ctx, tenantID, rep)
	r.findAllocationGaps(ctx, tenantID, rep)
	r.findConsistencyIssues(ctx, tenantID, rep)

	rep.Summary.TotalFindings = rep.Summary.Duplicates + rep.Summary.Orphans +
		rep.Summary.ExcessAlloc + rep.Summary.SubAlloc +
		rep.Summary.Consistency
	return rep, nil
}

// ── Duplicates ─────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findDuplicates(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
	tables := []struct {
		name         string
		entityType   string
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
			rep.Findings = append(rep.Findings, report.ReconciliationFinding{
				Severity:   "WARN",
				Category:   "duplicate",
				EntityType: t.entityType,
				Message:    fmt.Sprintf("query failed: %v", err),
			})
			continue
		}

		for rows.Next() {
			var sourceEventID string
			var count int64
			if err := rows.Scan(&sourceEventID, &count); err != nil {
				continue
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
		rows.Close()
	}
}

// ── Orphans ────────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findOrphans(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
	// Commission sem Transaction correspondente (mesmo plan_hash + contract_id)
	r.findCommissionWithoutTransaction(ctx, tenantID, rep)

	// Transaction comissao sem Commission correspondente
	r.findTransactionWithoutCommission(ctx, tenantID, rep)

	// PayoutOrder (broker) sem Commission vinculada via payout_order_id
	r.findPayoutWithoutCommission(ctx, tenantID, rep)
}

func (r *reconciliationPostgresRepository) findCommissionWithoutTransaction(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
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
		return // skip on error, non-critical
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			continue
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
}

func (r *reconciliationPostgresRepository) findTransactionWithoutCommission(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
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
		return
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			continue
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
}

func (r *reconciliationPostgresRepository) findPayoutWithoutCommission(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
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
		return
	}
	defer rows.Close()

	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			continue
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
}

// ── Allocation Gaps ────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findAllocationGaps(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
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
		return
	}
	defer rows.Close()

	for rows.Next() {
		var contractID string
		var commTotal, txTotal float64
		if err := rows.Scan(&contractID, &commTotal, &txTotal); err != nil {
			continue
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
}

// ── Consistency ────────────────────────────────────────────────────

func (r *reconciliationPostgresRepository) findConsistencyIssues(ctx context.Context, tenantID string, rep *report.ReconciliationReport) {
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
		return
	}
	defer rows.Close()

	for rows.Next() {
		var id, commStatus, payoutStatus string
		if err := rows.Scan(&id, &commStatus, &payoutStatus); err != nil {
			continue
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
}
