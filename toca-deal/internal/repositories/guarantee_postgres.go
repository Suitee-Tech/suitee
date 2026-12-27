package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/guarantee"
)

type guaranteePostgresRepository struct {
	db *database.PostgresDB
}

func NewGuaranteePostgresRepository(db *database.PostgresDB) guarantee.Repository {
	return &guaranteePostgresRepository{db: db}
}

const guaranteeSelectCols = `
	id, tenant_id, deal_id, COALESCE(contract_id::text, ''), is_active,
	type, legal_category, COALESCE(subtype, ''), workflow_status, payout_mode,
	provider_code, COALESCE(provider_ref, ''), bureau_code, COALESCE(bureau_ref, ''),
	COALESCE(policy_or_ref, ''), COALESCE(total_amount_cents, 0), COALESCE(installments, 0),
	COALESCE(installment_cents, 0), charge_monthly, billing_channel,
	COALESCE(TO_CHAR(valid_from, 'YYYY-MM-DD'), ''),
	COALESCE(TO_CHAR(valid_until, 'YYYY-MM-DD'), ''),
	COALESCE(base_rent_cents, 0), COALESCE(condominium_cents, 0),
	COALESCE(iptu_monthly_cents, 0), COALESCE(fire_insurance_cents, 0),
	COALESCE(package_cents, 0), COALESCE(tenant_total_monthly_cents, 0),
	COALESCE(move_in_cents, 0), COALESCE(verified_income_cents, 0),
	COALESCE(income_multiple, 0), commission_kind, COALESCE(commission_cents, 0),
	COALESCE(rejection_internal, ''), COALESCE(restriction_note, ''),
	COALESCE(coverages, '[]'::jsonb), COALESCE(details, '{}'::jsonb),
	COALESCE(provider_state, '{}'::jsonb),
	inactivated_at, COALESCE(inactivated_reason, ''), activated_at,
	version, COALESCE(created_by::text, ''), created_at, updated_at
`

type guaranteeScanner interface {
	Scan(dest ...any) error
}

func scanGuarantee(s guaranteeScanner) (*guarantee.Guarantee, error) {
	var (
		g          guarantee.Guarantee
		typ        string
		legalCat   string
		sub        string
		status     string
		payoutMode string
		billingCh  string
		commKind   string
		covRaw     []byte
		detRaw     []byte
		provRaw    []byte
		inactAt    sql.NullTime
		actAt      sql.NullTime
	)
	if err := s.Scan(
		&g.ID, &g.TenantID, &g.DealID, &g.ContractID, &g.IsActive,
		&typ, &legalCat, &sub, &status, &payoutMode,
		&g.ProviderCode, &g.ProviderRef, &g.BureauCode, &g.BureauRef,
		&g.PolicyOrRef, &g.TotalAmountCents, &g.Installments,
		&g.InstallmentCents, &g.ChargeMonthly, &billingCh,
		&g.ValidFrom, &g.ValidUntil,
		&g.BaseRentCents, &g.CondominiumCents,
		&g.IPTUMonthlyCents, &g.FireInsuranceCents,
		&g.PackageCents, &g.TenantTotalMonthlyCents,
		&g.MoveInCents, &g.VerifiedIncomeCents,
		&g.IncomeMultiple, &commKind, &g.CommissionCents,
		&g.RejectionInternal, &g.RestrictionNote,
		&covRaw, &detRaw, &provRaw,
		&inactAt, &g.InactivatedReason, &actAt,
		&g.Version, &g.CreatedBy, &g.CreatedAt, &g.UpdatedAt,
	); err != nil {
		return nil, err
	}
	g.Type = guarantee.Type(typ)
	g.LegalCategory = guarantee.LegalCategory(legalCat)
	g.Subtype = guarantee.Subtype(sub)
	g.WorkflowStatus = guarantee.WorkflowStatus(status)
	g.PayoutMode = guarantee.PayoutMode(payoutMode)
	g.BillingChannel = guarantee.BillingChannel(billingCh)
	g.CommissionKind = guarantee.CommissionKind(commKind)
	if len(covRaw) > 0 {
		_ = json.Unmarshal(covRaw, &g.Coverages)
	}
	if len(detRaw) > 0 {
		_ = json.Unmarshal(detRaw, &g.Details)
	}
	if len(provRaw) > 0 {
		_ = json.Unmarshal(provRaw, &g.ProviderState)
	}
	if inactAt.Valid {
		t := inactAt.Time
		g.InactivatedAt = &t
	}
	if actAt.Valid {
		t := actAt.Time
		g.ActivatedAt = &t
	}
	return &g, nil
}

func nullableString(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}

func nullableUUID(s string) any {
	if _, err := uuid.Parse(strings.TrimSpace(s)); err != nil {
		return nil
	}
	return strings.TrimSpace(s)
}

func nullableDate(s string) any {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	return strings.TrimSpace(s)
}

func mapGuaranteeWriteError(err error) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" &&
		(pgErr.ConstraintName == "uq_deal_guarantees_active_deal" || pgErr.ConstraintName == "uq_deal_guarantees_active_contract") {
		return guarantee.ErrConflict
	}
	return err
}

func marshalJSONOrDefault(v any, fallback string) string {
	raw, err := json.Marshal(v)
	if err != nil || string(raw) == "null" {
		return fallback
	}
	return string(raw)
}

func (r *guaranteePostgresRepository) GetActiveByDeal(ctx context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	q := `SELECT ` + guaranteeSelectCols + `
		FROM deal.deal_guarantees
		WHERE tenant_id = $1 AND deal_id = $2 AND is_active = TRUE
		LIMIT 1`
	g, err := scanGuarantee(r.db.QueryRowContext(ctx, q, tenantID, dealID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return g, nil
}

// GetActiveByDealService reads via the BYPASSRLS service pool for the
// cross-tenant client portal AFTER deal ownership has been verified.
func (r *guaranteePostgresRepository) GetActiveByDealService(ctx context.Context, tenantID, dealID string) (*guarantee.Guarantee, error) {
	q := `SELECT ` + guaranteeSelectCols + `
		FROM deal.deal_guarantees
		WHERE tenant_id = $1 AND deal_id = $2 AND is_active = TRUE
		LIMIT 1`
	g, err := scanGuarantee(r.db.QueryServiceRow(ctx, q, tenantID, dealID))
	if errors.Is(err, pgx.ErrNoRows) || errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return g, nil
}

func (r *guaranteePostgresRepository) GetActiveByContract(ctx context.Context, tenantID, contractID string) (*guarantee.Guarantee, error) {
	q := `SELECT ` + guaranteeSelectCols + `
		FROM deal.deal_guarantees
		WHERE tenant_id = $1 AND contract_id = $2 AND is_active = TRUE
		LIMIT 1`
	g, err := scanGuarantee(r.db.QueryRowContext(ctx, q, tenantID, contractID))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return g, nil
}

func (r *guaranteePostgresRepository) ListHistoryByDeal(ctx context.Context, tenantID, dealID string) ([]*guarantee.Guarantee, error) {
	q := `SELECT ` + guaranteeSelectCols + `
		FROM deal.deal_guarantees
		WHERE tenant_id = $1 AND deal_id = $2
		ORDER BY is_active DESC, created_at DESC
		LIMIT 50`
	rows, err := r.db.QueryContext(ctx, q, tenantID, dealID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*guarantee.Guarantee, 0)
	for rows.Next() {
		g, err := scanGuarantee(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// ReplaceActive atomically deactivates any existing active row for the deal
// and inserts the new guarantee row, preserving Art. 37 uniqueness and audit history.
func (r *guaranteePostgresRepository) ReplaceActive(ctx context.Context, g *guarantee.Guarantee, inactiveReason string) error {
	if g.ID == "" {
		g.ID = uuid.NewString()
	}
	g.IsActive = true
	g.Version = 1
	g.ProviderCode = guarantee.NormalizeCode(g.ProviderCode)
	g.BureauCode = guarantee.NormalizeCode(g.BureauCode)
	now := time.Now().UTC()
	g.CreatedAt = now
	g.UpdatedAt = now
	reason := strings.TrimSpace(inactiveReason)
	if reason == "" {
		reason = "replaced_by_new_selection"
	}
	return r.db.RunInTxContext(ctx, func(txCtx context.Context) error {
		if _, err := r.db.ExecContext(txCtx, `
			UPDATE deal.deal_guarantees
			SET is_active = FALSE,
			    inactivated_at = NOW(),
			    inactivated_reason = $3,
			    updated_at = NOW(),
			    version = version + 1
			WHERE tenant_id = $1 AND deal_id = $2 AND is_active = TRUE
		`, g.TenantID, g.DealID, reason); err != nil {
			return fmt.Errorf("deactivate previous guarantee: %w", err)
		}
		_, err := r.db.ExecContext(txCtx, `
			INSERT INTO deal.deal_guarantees (
				id, tenant_id, deal_id, contract_id, is_active,
				type, legal_category, subtype, workflow_status, payout_mode,
				provider_code, provider_ref, bureau_code, bureau_ref,
				policy_or_ref, total_amount_cents, installments, installment_cents,
				charge_monthly, billing_channel, valid_from, valid_until,
				base_rent_cents, condominium_cents, iptu_monthly_cents, fire_insurance_cents,
				package_cents, tenant_total_monthly_cents, move_in_cents,
				verified_income_cents, income_multiple, commission_kind, commission_cents,
				rejection_internal, restriction_note, coverages, details, provider_state,
				activated_at, version, created_by, created_at, updated_at
			) VALUES (
				$1, $2, $3, $4, TRUE,
				$5, $6, $7, $8, $9,
				$10, $11, $12, $13,
				$14, $15, $16, $17,
				$18, $19, $20, $21,
				$22, $23, $24, $25,
				$26, $27, $28,
				$29, $30, $31, $32,
				$33, $34, $35::jsonb, $36::jsonb, $37::jsonb,
				$38, 1, $39, $40, $40
			)
		`,
			g.ID, g.TenantID, g.DealID, nullableUUID(g.ContractID),
			string(g.Type), string(g.LegalCategory), nullableString(string(g.Subtype)), string(g.WorkflowStatus), string(g.PayoutMode),
			g.ProviderCode, nullableString(g.ProviderRef), g.BureauCode, nullableString(g.BureauRef),
			nullableString(g.PolicyOrRef), g.TotalAmountCents, g.Installments, g.InstallmentCents,
			g.ChargeMonthly, string(g.BillingChannel), nullableDate(g.ValidFrom), nullableDate(g.ValidUntil),
			g.BaseRentCents, g.CondominiumCents, g.IPTUMonthlyCents, g.FireInsuranceCents,
			g.PackageCents, g.TenantTotalMonthlyCents, g.MoveInCents,
			g.VerifiedIncomeCents, g.IncomeMultiple, string(g.CommissionKind), g.CommissionCents,
			nullableString(g.RejectionInternal), nullableString(g.RestrictionNote),
			marshalJSONOrDefault(g.Coverages, "[]"),
			marshalJSONOrDefault(g.Details, "{}"),
			marshalJSONOrDefault(g.ProviderState, "{}"),
			g.ActivatedAt, nullableUUID(g.CreatedBy), now,
		)
		return mapGuaranteeWriteError(err)
	})
}

func (r *guaranteePostgresRepository) UpdateActive(ctx context.Context, g *guarantee.Guarantee, expectedVersion int) error {
	g.ProviderCode = guarantee.NormalizeCode(g.ProviderCode)
	g.BureauCode = guarantee.NormalizeCode(g.BureauCode)
	now := time.Now().UTC()
	res, err := r.db.ExecContext(ctx, `
		UPDATE deal.deal_guarantees
		SET legal_category = $4,
		    subtype = $5,
		    workflow_status = $6,
		    payout_mode = $7,
		    provider_code = $8,
		    provider_ref = $9,
		    bureau_code = $10,
		    bureau_ref = $11,
		    policy_or_ref = $12,
		    total_amount_cents = $13,
		    installments = $14,
		    installment_cents = $15,
		    charge_monthly = $16,
		    billing_channel = $17,
		    valid_from = $18,
		    valid_until = $19,
		    base_rent_cents = $20,
		    condominium_cents = $21,
		    iptu_monthly_cents = $22,
		    fire_insurance_cents = $23,
		    package_cents = $24,
		    tenant_total_monthly_cents = $25,
		    move_in_cents = $26,
		    verified_income_cents = $27,
		    income_multiple = $28,
		    commission_kind = $29,
		    commission_cents = $30,
		    rejection_internal = $31,
		    restriction_note = $32,
		    coverages = $33::jsonb,
		    details = $34::jsonb,
		    provider_state = $35::jsonb,
		    activated_at = $36,
		    version = version + 1,
		    updated_at = $37
		WHERE id = $1 AND tenant_id = $2 AND is_active = TRUE AND version = $3
	`,
		g.ID, g.TenantID, expectedVersion,
		string(g.LegalCategory), nullableString(string(g.Subtype)), string(g.WorkflowStatus), string(g.PayoutMode),
		g.ProviderCode, nullableString(g.ProviderRef), g.BureauCode, nullableString(g.BureauRef),
		nullableString(g.PolicyOrRef), g.TotalAmountCents, g.Installments, g.InstallmentCents,
		g.ChargeMonthly, string(g.BillingChannel), nullableDate(g.ValidFrom), nullableDate(g.ValidUntil),
		g.BaseRentCents, g.CondominiumCents, g.IPTUMonthlyCents, g.FireInsuranceCents,
		g.PackageCents, g.TenantTotalMonthlyCents, g.MoveInCents,
		g.VerifiedIncomeCents, g.IncomeMultiple, string(g.CommissionKind), g.CommissionCents,
		nullableString(g.RejectionInternal), nullableString(g.RestrictionNote),
		marshalJSONOrDefault(g.Coverages, "[]"),
		marshalJSONOrDefault(g.Details, "{}"),
		marshalJSONOrDefault(g.ProviderState, "{}"),
		g.ActivatedAt, now,
	)
	if err != nil {
		return err
	}
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return guarantee.ErrConflict
	}
	g.Version = expectedVersion + 1
	g.UpdatedAt = now
	return nil
}

func (r *guaranteePostgresRepository) BindContract(ctx context.Context, tenantID, guaranteeID, contractID string, newStatus guarantee.WorkflowStatus) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE deal.deal_guarantees
		SET contract_id = $3,
		    workflow_status = $4,
		    version = version + 1,
		    updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND is_active = TRUE
	`, guaranteeID, tenantID, nullableUUID(contractID), string(newStatus))
	return err
}

func (r *guaranteePostgresRepository) RepointContract(ctx context.Context, tenantID, guaranteeID, newContractID string) error {
	res, err := r.db.ExecContext(ctx, `
		UPDATE deal.deal_guarantees
		SET contract_id = $3,
		    version = version + 1,
		    updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND is_active = TRUE
	`, guaranteeID, tenantID, nullableUUID(newContractID))
	if err != nil {
		return err
	}
	if n, rowsErr := res.RowsAffected(); rowsErr == nil && n == 0 {
		return guarantee.ErrNotFound
	}
	return nil
}

func (r *guaranteePostgresRepository) SupersedeForContract(ctx context.Context, tenantID, contractID, reason string) error {
	_, err := r.db.ExecContext(ctx, `
		UPDATE deal.deal_guarantees
		SET is_active = FALSE,
		    inactivated_at = NOW(),
		    inactivated_reason = $3,
		    version = version + 1,
		    updated_at = NOW()
		WHERE tenant_id = $1 AND contract_id = $2 AND is_active = TRUE
	`, tenantID, contractID, reason)
	return err
}

// ListExpiringService scans active guarantees across tenants expiring on or
// before maxValidUntil (YYYY-MM-DD) using keyset pagination over
// idx_deal_guarantees_expiring_global (valid_until, id).
func (r *guaranteePostgresRepository) ListExpiringService(ctx context.Context, maxValidUntil, afterValidUntil, afterID string, limit int) ([]*guarantee.Guarantee, error) {
	if limit <= 0 || limit > 1000 {
		limit = 500
	}
	afterValidUntil = strings.TrimSpace(afterValidUntil)
	afterID = strings.TrimSpace(afterID)
	q := `SELECT ` + guaranteeSelectCols + `
		FROM deal.deal_guarantees
		WHERE is_active = TRUE
		  AND workflow_status = 'GARANTIA_ATIVA'
		  AND valid_until IS NOT NULL
		  AND valid_until <= $1::date
		  AND (
		      $2::text = ''
		      OR valid_until > $2::date
		      OR (valid_until = $2::date AND ($3::text = '' OR id > NULLIF($3::text, '')::uuid))
		  )
		ORDER BY valid_until ASC, id ASC
		LIMIT $4`
	rows, err := r.db.QueryServiceRows(ctx, q, maxValidUntil, afterValidUntil, afterID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]*guarantee.Guarantee, 0)
	for rows.Next() {
		g, err := scanGuarantee(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// UpdateExpiryStateService persists alert markers and/or transitions a guarantee
// to GARANTIA_DESCOBERTA from the cross-tenant expiry sweep with optimistic lock.
func (r *guaranteePostgresRepository) UpdateExpiryStateService(ctx context.Context, g *guarantee.Guarantee, expectedVersion int) error {
	tag, err := r.db.ExecServiceRows(ctx, `
		UPDATE deal.deal_guarantees
		SET workflow_status = $4,
		    provider_state = $5::jsonb,
		    version = version + 1,
		    updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND is_active = TRUE AND version = $3
	`, g.ID, g.TenantID, expectedVersion, string(g.WorkflowStatus), marshalJSONOrDefault(g.ProviderState, "{}"))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return guarantee.ErrConflict
	}
	g.Version = expectedVersion + 1
	return nil
}
