package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan_draft"
)

type saleBillingPlanDraftPostgresRepository struct {
	db *database.PostgresDB
}

func NewSaleBillingPlanDraftPostgresRepository(db *database.PostgresDB) sale_billing_plan_draft.Repository {
	return &saleBillingPlanDraftPostgresRepository{db: db}
}

// Upsert substitui o draft ativo se houver um para o mesmo (tenant,
// deal); caso contrário insere novo. Reusa o índice partial
// uq_finance_sbp_draft_deal (consumed_at IS NULL) como chave de
// conflito — ON CONFLICT DO UPDATE bumpa metadata + updated_at sem
// criar row duplicada.
func (r *saleBillingPlanDraftPostgresRepository) Upsert(ctx context.Context, d *sale_billing_plan_draft.Draft) error {
	d.UpdatedAt = time.Now()
	metadata, err := json.Marshal(d)
	if err != nil {
		return fmt.Errorf("sale_billing_plan_draft marshal failed: %w", err)
	}
	// O índice único partial (tenant_id, metadata->>'deal_id') WHERE
	// consumed_at IS NULL não pode ser referenciado diretamente em
	// ON CONFLICT (predicate-aware constraints precisam ser nomeadas
	// como exclusion). Usamos SELECT-then-UPDATE/INSERT explícito que
	// respeita exatamente o predicate do índice, dentro de uma
	// transação para garantir atomicidade contra a unique-violation.
	return r.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		var existingID string
		lookupErr := tx.QueryRowContext(ctx, `
			SELECT id
			FROM financial.sale_billing_plan_drafts
			WHERE tenant_id = $1
			  AND (metadata->>'deal_id') = $2
			  AND consumed_at IS NULL
			LIMIT 1
		`, d.TenantID, d.DealID).Scan(&existingID)
		if lookupErr != nil && !errors.Is(lookupErr, sql.ErrNoRows) {
			return fmt.Errorf("sale_billing_plan_draft existing lookup failed: %w", lookupErr)
		}

		if existingID != "" {
			// Preserva o ID original — UI pode estar referenciando esse row.
			d.ID = existingID
			updated, _ := json.Marshal(d)
			if _, err := tx.ExecContext(ctx, `
				UPDATE financial.sale_billing_plan_drafts
				SET metadata = $1, updated_at = NOW()
				WHERE id = $2 AND tenant_id = $3 AND consumed_at IS NULL
			`, string(updated), existingID, d.TenantID); err != nil {
				return err
			}
			return nil
		}
		return tx.QueryRowContext(ctx, `
			INSERT INTO financial.sale_billing_plan_drafts (id, tenant_id, metadata)
			VALUES ($1, $2, $3)
			RETURNING created_at
		`, d.ID, d.TenantID, string(metadata)).Scan(&d.CreatedAt)
	})
}

func (r *saleBillingPlanDraftPostgresRepository) GetActiveByDeal(ctx context.Context, tenantID, dealID string) (*sale_billing_plan_draft.Draft, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM financial.sale_billing_plan_drafts
		WHERE tenant_id = $1
		  AND (metadata->>'deal_id') = $2
		  AND consumed_at IS NULL
		LIMIT 1
	`, tenantID, dealID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("sale_billing_plan_draft lookup failed: %w", err)
	}
	var d sale_billing_plan_draft.Draft
	if err := json.Unmarshal(metadata, &d); err != nil {
		return nil, err
	}
	return &d, nil
}

func (r *saleBillingPlanDraftPostgresRepository) MarkConsumed(ctx context.Context, tenantID, dealID string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE financial.sale_billing_plan_drafts
		SET consumed_at = NOW(), updated_at = NOW()
		WHERE tenant_id = $1
		  AND (metadata->>'deal_id') = $2
		  AND consumed_at IS NULL
	`, tenantID, dealID)
	return err
}
