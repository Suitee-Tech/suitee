package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/sale_billing_plan"
)

type saleBillingPlanPostgresRepository struct {
	db *database.PostgresDB
}

func NewSaleBillingPlanPostgresRepository(db *database.PostgresDB) sale_billing_plan.Repository {
	return &saleBillingPlanPostgresRepository{db: db}
}

func (r *saleBillingPlanPostgresRepository) Create(ctx context.Context, plan *sale_billing_plan.SaleBillingPlan) error {
	plan.CreatedAt = time.Now()
	metadata, _ := json.Marshal(plan)

	// FIN-COM-11: idempotência por source_event_id. ON CONFLICT
	// garante que o mesmo contrato não gere planos duplicados
	// em caso de reenvio do evento contract.signed.
	if plan.SourceEventID != "" {
		query := `INSERT INTO financial.sale_billing_plan (id, tenant_id, metadata)
			VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id, ((metadata->>'source_event_id')))
			WHERE deleted_at IS NULL AND (metadata->>'source_event_id') IS NOT NULL
			DO NOTHING
			RETURNING created_at`
		row := r.db.QueryRowContext(ctx, query, plan.ID, plan.TenantID, string(metadata))
		if err := row.Scan(&plan.CreatedAt); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				// Already exists — safe retry.
				return nil
			}
			return err
		}
		return nil
	}

	query := `INSERT INTO financial.sale_billing_plan (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, plan.ID, plan.TenantID, string(metadata)).Scan(&plan.CreatedAt)
}

func (r *saleBillingPlanPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*sale_billing_plan.SaleBillingPlan, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx,
		"SELECT metadata FROM financial.sale_billing_plan WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
		id, tenantID,
	).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("sale_billing_plan not found: %w", err)
	}
	var p sale_billing_plan.SaleBillingPlan
	if err := json.Unmarshal(metadata, &p); err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *saleBillingPlanPostgresRepository) GetByContractID(ctx context.Context, tenantID, contractID string) (*sale_billing_plan.SaleBillingPlan, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, `
		SELECT metadata
		FROM financial.sale_billing_plan
		WHERE tenant_id = $1 AND deleted_at IS NULL AND (metadata->>'contract_id') = $2
		ORDER BY created_at DESC
		LIMIT 1
	`, tenantID, contractID).Scan(&metadata)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("sale_billing_plan lookup failed: %w", err)
	}
	var p sale_billing_plan.SaleBillingPlan
	if err := json.Unmarshal(metadata, &p); err != nil {
		return nil, err
	}
	return &p, nil
}

func (r *saleBillingPlanPostgresRepository) Update(ctx context.Context, plan *sale_billing_plan.SaleBillingPlan) error {
	plan.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(plan)
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.sale_billing_plan SET metadata = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL",
		string(metadata), plan.ID, plan.TenantID,
	)
	return err
}

func (r *saleBillingPlanPostgresRepository) Delete(ctx context.Context, tenantID, id string) error {
	_, err := r.db.ExecContext(ctx,
		"UPDATE financial.sale_billing_plan SET deleted_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL",
		id, tenantID,
	)
	return err
}
