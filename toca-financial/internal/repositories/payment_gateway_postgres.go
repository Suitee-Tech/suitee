package repositories

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/oginoino/toca/pkg/database"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
)

// PaymentGatewayRepository manages financial.tenant_payment_gateways and
// financial.payment_gateway_credential_rotations via ServicePool (BYPASSRLS)
// with explicit tenant_id predicates on every query. Callers MUST authorize
// finance:read / finance:manage_gateway + step-up before invoking mutations.
type PaymentGatewayRepository struct {
	db *database.PostgresDB
}

func NewPaymentGatewayRepository(db *database.PostgresDB) *PaymentGatewayRepository {
	return &PaymentGatewayRepository{db: db}
}

const pgConfigSelectCols = `
	id::text, tenant_id::text, provider, environment, status, is_default,
	webhook_key_hash, COALESCE(webhook_key_enc, ''), COALESCE(webhook_key_last6, ''),
	COALESCE(previous_webhook_key_hash, ''), previous_webhook_key_expires_at,
	COALESCE(api_key_enc, ''), COALESCE(api_key_last4, ''),
	COALESCE(webhook_secret_enc, ''), has_webhook_secret,
	COALESCE(webhook_header, ''), webhook_sig_encoding, webhook_sig_algo,
	COALESCE(allowed_ips::text[], '{}'), COALESCE(enabled_methods, '{}'),
	gateway_fee_bearer, settlement_release_policy,
	auto_cancel_on_manual_pay, auto_cancel_on_edit,
	COALESCE(base_url_override, ''), COALESCE(success_url, ''), COALESCE(cancel_url, ''),
	key_version, revision, sandbox_allowed,
	last_tested_at, last_test_ok, COALESCE(last_test_error, ''),
	sandbox_validated_at, duplicate_test_passed_at, invalid_sig_test_passed_at,
	last_simulated_at, last_webhook_at, COALESCE(last_webhook_status, ''),
	COALESCE(production_checklist_override_by, ''), production_checklist_override_at,
	COALESCE(production_checklist_override_reason, ''),
	lgpd_dpa_accepted_at, intl_transfer_ack_at, COALESCE(tos_version, ''),
	COALESCE(created_by, ''), COALESCE(updated_by, ''),
	created_at, updated_at, deleted_at`

func scanPGConfig(scan func(dest ...any) error) (*gc.Config, error) {
	var c gc.Config
	var env, status, feeBearer, settPolicy string
	var allowedIPs, enabledMethods []string
	err := scan(
		&c.ID, &c.TenantID, &c.Provider, &env, &status, &c.IsDefault,
		&c.WebhookKeyHash, &c.WebhookKeyEnc, &c.WebhookKeyLast6,
		&c.PreviousWebhookKeyHash, &c.PreviousWebhookKeyExpiresAt,
		&c.APIKeyEnc, &c.APIKeyLast4,
		&c.WebhookSecretEnc, &c.HasWebhookSecret,
		&c.WebhookHeader, &c.WebhookSigEncoding, &c.WebhookSigAlgo,
		&allowedIPs, &enabledMethods,
		&feeBearer, &settPolicy,
		&c.AutoCancelOnManualPay, &c.AutoCancelOnEdit,
		&c.BaseURLOverride, &c.SuccessURL, &c.CancelURL,
		&c.KeyVersion, &c.Revision, &c.SandboxAllowed,
		&c.LastTestedAt, &c.LastTestOK, &c.LastTestError,
		&c.SandboxValidatedAt, &c.DuplicateTestPassedAt, &c.InvalidSigTestPassedAt,
		&c.LastSimulatedAt, &c.LastWebhookAt, &c.LastWebhookStatus,
		&c.ProductionChecklistOverrideBy, &c.ProductionChecklistOverrideAt,
		&c.ProductionChecklistOverrideReason,
		&c.LGPDDPAAcceptedAt, &c.IntlTransferAckAt, &c.ToSVersion,
		&c.CreatedBy, &c.UpdatedBy,
		&c.CreatedAt, &c.UpdatedAt, &c.DeletedAt,
	)
	if err != nil {
		return nil, err
	}
	c.Environment = gc.Environment(env)
	c.Status = gc.Status(status)
	c.GatewayFeeBearer = gc.FeeBearer(feeBearer)
	c.SettlementReleasePolicy = gc.SettlementReleasePolicy(settPolicy)
	c.AllowedIPs = allowedIPs
	c.EnabledMethods = enabledMethods
	return &c, nil
}

// lockTenantEnv acquires the canonical advisory lock for (tenant_id, env) so
// concurrent activations, disables, and webhook-key rotations never deadlock.
func (r *PaymentGatewayRepository) lockTenantEnv(ctx context.Context, tenantID string, env gc.Environment) error {
	lockKey := tenantID + ":payment_gateway:" + string(env)
	_, err := r.db.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, lockKey)
	return err
}

func (r *PaymentGatewayRepository) ListByTenant(ctx context.Context, tenantID string) ([]*gc.Config, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, errors.New("tenant context required")
	}
	var out []*gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE tenant_id = $1::uuid AND deleted_at IS NULL
			 ORDER BY environment DESC, is_default DESC, provider ASC`,
			tenantID,
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			cfg, sErr := scanPGConfig(rows.Scan)
			if sErr != nil {
				return sErr
			}
			out = append(out, cfg)
		}
		return rows.Err()
	})
	return out, err
}

func (r *PaymentGatewayRepository) GetByID(ctx context.Context, tenantID, configID string) (*gc.Config, error) {
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(configID) == "" {
		return nil, gc.ErrNotFound
	}
	var cfg *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		var sErr error
		cfg, sErr = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		return sErr
	})
	if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
		return nil, gc.ErrNotFound
	}
	return cfg, err
}

func (r *PaymentGatewayRepository) GetDefault(ctx context.Context, tenantID string, env gc.Environment) (*gc.Config, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, gc.ErrNotFound
	}
	var cfg *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		var sErr error
		cfg, sErr = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE tenant_id = $1::uuid AND environment = $2
			   AND is_default = true AND status = 'active' AND deleted_at IS NULL
			 LIMIT 1`,
			tenantID, string(env),
		).Scan)
		return sErr
	})
	if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
		return nil, gc.ErrNotFound
	}
	return cfg, err
}

// GetByWebhookKeyHash resolves a public webhook delivery via SHA-256 hash.
// Matches current webhook_key_hash OR unexpired previous_webhook_key_hash for
// configs in ('active', 'webhook_only').
func (r *PaymentGatewayRepository) GetByWebhookKeyHash(ctx context.Context, keyHash string, now time.Time) (*gc.Config, bool, error) {
	if strings.TrimSpace(keyHash) == "" {
		return nil, false, gc.ErrNotFound
	}
	var cfg *gc.Config
	var usedPrevious bool
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		row := r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+`, (webhook_key_hash <> $1) AS used_previous
			 FROM financial.tenant_payment_gateways
			 WHERE deleted_at IS NULL
			   AND status IN ('active', 'webhook_only')
			   AND (
			       webhook_key_hash = $1
			       OR (previous_webhook_key_hash = $1 AND previous_webhook_key_expires_at > $2)
			   )
			 LIMIT 1`,
			keyHash, now.UTC(),
		)
		var sErr error
		var c gc.Config
		var env, status, feeBearer, settPolicy string
		var allowedIPs, enabledMethods []string
		sErr = row.Scan(
			&c.ID, &c.TenantID, &c.Provider, &env, &status, &c.IsDefault,
			&c.WebhookKeyHash, &c.WebhookKeyEnc, &c.WebhookKeyLast6,
			&c.PreviousWebhookKeyHash, &c.PreviousWebhookKeyExpiresAt,
			&c.APIKeyEnc, &c.APIKeyLast4,
			&c.WebhookSecretEnc, &c.HasWebhookSecret,
			&c.WebhookHeader, &c.WebhookSigEncoding, &c.WebhookSigAlgo,
			&allowedIPs, &enabledMethods,
			&feeBearer, &settPolicy,
			&c.AutoCancelOnManualPay, &c.AutoCancelOnEdit,
			&c.BaseURLOverride, &c.SuccessURL, &c.CancelURL,
			&c.KeyVersion, &c.Revision, &c.SandboxAllowed,
			&c.LastTestedAt, &c.LastTestOK, &c.LastTestError,
			&c.SandboxValidatedAt, &c.DuplicateTestPassedAt, &c.InvalidSigTestPassedAt,
			&c.LastSimulatedAt, &c.LastWebhookAt, &c.LastWebhookStatus,
			&c.ProductionChecklistOverrideBy, &c.ProductionChecklistOverrideAt,
			&c.ProductionChecklistOverrideReason,
			&c.LGPDDPAAcceptedAt, &c.IntlTransferAckAt, &c.ToSVersion,
			&c.CreatedBy, &c.UpdatedBy,
			&c.CreatedAt, &c.UpdatedAt, &c.DeletedAt,
			&usedPrevious,
		)
		if sErr != nil {
			return sErr
		}
		c.Environment = gc.Environment(env)
		c.Status = gc.Status(status)
		c.GatewayFeeBearer = gc.FeeBearer(feeBearer)
		c.SettlementReleasePolicy = gc.SettlementReleasePolicy(settPolicy)
		c.AllowedIPs = []string(allowedIPs)
		c.EnabledMethods = []string(enabledMethods)
		cfg = &c
		return nil
	})
	if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
		return nil, false, gc.ErrNotFound
	}
	return cfg, usedPrevious, err
}

func (r *PaymentGatewayRepository) Create(ctx context.Context, cfg *gc.Config, rot gc.Rotation) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		if err := r.lockTenantEnv(txCtx, cfg.TenantID, cfg.Environment); err != nil {
			return err
		}
		err := r.db.QueryRow(
			txCtx,
			`INSERT INTO financial.tenant_payment_gateways (
				id, tenant_id, provider, environment, status, is_default,
				webhook_key_hash, webhook_key_enc, webhook_key_last6,
				api_key_enc, api_key_last4, webhook_secret_enc,
				webhook_header, webhook_sig_encoding, webhook_sig_algo,
				allowed_ips, enabled_methods,
				gateway_fee_bearer, settlement_release_policy,
				auto_cancel_on_manual_pay, auto_cancel_on_edit,
				base_url_override, success_url, cancel_url,
				key_version, revision, sandbox_allowed,
				lgpd_dpa_accepted_at, intl_transfer_ack_at, tos_version,
				created_by, updated_by
			) VALUES (
				$1::uuid, $2::uuid, $3, $4, $5, $6,
				$7, NULLIF($8, ''), NULLIF($9, ''),
				NULLIF($10, ''), NULLIF($11, ''), NULLIF($12, ''),
				NULLIF($13, ''), $14, $15,
				$16::cidr[], $17::text[],
				$18, $19,
				$20, $21,
				NULLIF($22, ''), NULLIF($23, ''), NULLIF($24, ''),
				$25, 1, $26,
				$27, $28, NULLIF($29, ''),
				NULLIF($30, ''), NULLIF($31, '')
			) RETURNING created_at, updated_at, revision, has_webhook_secret`,
			cfg.ID, cfg.TenantID, cfg.Provider, string(cfg.Environment), string(cfg.Status), cfg.IsDefault,
			cfg.WebhookKeyHash, cfg.WebhookKeyEnc, cfg.WebhookKeyLast6,
			cfg.APIKeyEnc, cfg.APIKeyLast4, cfg.WebhookSecretEnc,
			cfg.WebhookHeader, cfg.WebhookSigEncoding, cfg.WebhookSigAlgo,
			nonNilSlice(cfg.AllowedIPs), nonNilSlice(cfg.EnabledMethods),
			string(cfg.GatewayFeeBearer), string(cfg.SettlementReleasePolicy),
			cfg.AutoCancelOnManualPay, cfg.AutoCancelOnEdit,
			cfg.BaseURLOverride, cfg.SuccessURL, cfg.CancelURL,
			cfg.KeyVersion, cfg.SandboxAllowed,
			cfg.LGPDDPAAcceptedAt, cfg.IntlTransferAckAt, cfg.ToSVersion,
			cfg.CreatedBy, cfg.UpdatedBy,
		).Scan(&cfg.CreatedAt, &cfg.UpdatedAt, &cfg.Revision, &cfg.HasWebhookSecret)
		if err != nil {
			if isUniqueViolation(err) {
				return gc.ErrAlreadyExists
			}
			return fmt.Errorf("insert tenant payment gateway: %w", err)
		}
		rot.Revision = cfg.Revision
		return r.insertRotation(txCtx, rot)
	})
}

func (r *PaymentGatewayRepository) ActivateDefault(ctx context.Context, tenantID, configID string, expectedRev int, actorID string, stepUpVerified bool, overrideReason string, now time.Time) (*gc.Config, error) {
	var activated *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		cur, err := scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := r.lockTenantEnv(txCtx, tenantID, cur.Environment); err != nil {
			return err
		}
		// Re-read row under lock + FOR UPDATE so revision and status checks see
		// the latest committed state (prevents TOCTOU race with concurrent mutations).
		cur, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			 FOR UPDATE`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if expectedRev > 0 && cur.Revision != expectedRev {
			return gc.ErrRevisionConflict
		}
		if err := gc.ValidateStatusTransition(cur.Status, gc.StatusActive); err != nil {
			return err
		}

		// Demote previous active default of the same (tenant_id, environment) to webhook_only.
		rows, err := r.db.Query(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET status = 'webhook_only', is_default = false, revision = revision + 1, updated_by = $3
			  WHERE tenant_id = $1::uuid AND environment = $2
			    AND is_default = true AND status = 'active' AND id <> $4::uuid AND deleted_at IS NULL
			  RETURNING id::text, revision, key_version, COALESCE(api_key_last4, '')`,
			tenantID, string(cur.Environment), actorID, configID,
		)
		if err != nil {
			return err
		}
		var demoted []gc.Rotation
		for rows.Next() {
			var rot gc.Rotation
			if sErr := rows.Scan(&rot.GatewayConfigID, &rot.Revision, &rot.KeyVersion, &rot.APIKeyLast4); sErr != nil {
				rows.Close()
				return sErr
			}
			rot.TenantID = tenantID
			rot.ChangeType = "moved_to_webhook_only"
			rot.ActorID = actorID
			rot.StepUpVerified = stepUpVerified
			demoted = append(demoted, rot)
		}
		if rErr := rows.Err(); rErr != nil {
			rows.Close()
			return rErr
		}
		rows.Close()
		for _, rot := range demoted {
			if err := r.insertRotation(txCtx, rot); err != nil {
				return err
			}
		}

		var overrideBy, overrideReasonSQL any
		var overrideAt any
		if strings.TrimSpace(overrideReason) != "" {
			overrideBy = actorID
			overrideAt = now.UTC()
			overrideReasonSQL = strings.TrimSpace(overrideReason)
		}
		activated, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET status = 'active',
			        is_default = true,
			        revision = revision + 1,
			        updated_by = $3,
			        production_checklist_override_by = COALESCE($4, production_checklist_override_by),
			        production_checklist_override_at = COALESCE($5, production_checklist_override_at),
			        production_checklist_override_reason = COALESCE($6, production_checklist_override_reason)
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  RETURNING `+pgConfigSelectCols,
			configID, tenantID, actorID, overrideBy, overrideAt, overrideReasonSQL,
		).Scan)
		if err != nil {
			return err
		}
		if err := r.insertRotation(txCtx, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: activated.ID,
			Revision:        activated.Revision,
			ChangeType:      "activated",
			KeyVersion:      activated.KeyVersion,
			APIKeyLast4:     activated.APIKeyLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
			Note:            strings.TrimSpace(overrideReason),
		}); err != nil {
			return err
		}
		return nil
	})
	return activated, err
}

func (r *PaymentGatewayRepository) RotateWebhookKey(ctx context.Context, tenantID, configID string, expectedRev int, newHash, newEnc, newLast6 string, graceHours int, force bool, actorID string, stepUpVerified bool, now time.Time) (*gc.Config, error) {
	if graceHours < 0 || graceHours > 72 {
		return nil, gc.ErrInvalidGraceHours
	}
	var updated *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		cur, err := scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := r.lockTenantEnv(txCtx, tenantID, cur.Environment); err != nil {
			return err
		}
		cur, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			 WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			 FOR UPDATE`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if expectedRev > 0 && cur.Revision != expectedRev {
			return gc.ErrRevisionConflict
		}
		if graceHours > 0 && !force && cur.PreviousWebhookKeyExpiresAt != nil && cur.PreviousWebhookKeyExpiresAt.After(now.UTC()) {
			return gc.ErrRotationInProgress
		}
		var prevHash any
		var prevExp any
		if graceHours > 0 {
			prevHash = cur.WebhookKeyHash
			prevExp = now.UTC().Add(time.Duration(graceHours) * time.Hour)
		}
		updated, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET webhook_key_hash = $3,
			        webhook_key_enc = NULLIF($4, ''),
			        webhook_key_last6 = NULLIF($5, ''),
			        previous_webhook_key_hash = $6,
			        previous_webhook_key_expires_at = $7,
			        revision = revision + 1,
			        updated_by = $8
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  RETURNING `+pgConfigSelectCols,
			configID, tenantID, newHash, newEnc, newLast6, prevHash, prevExp, actorID,
		).Scan)
		if err != nil {
			return err
		}
		return r.insertRotation(txCtx, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: updated.ID,
			Revision:        updated.Revision,
			ChangeType:      "webhook_key_rotated",
			KeyVersion:      updated.KeyVersion,
			APIKeyLast4:     updated.APIKeyLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
			Note:            fmt.Sprintf("grace_hours=%d", graceHours),
		})
	})
	return updated, err
}

func (r *PaymentGatewayRepository) UpdateConfig(ctx context.Context, cfg *gc.Config, rot gc.Rotation, expectedRevision ...int) (*gc.Config, error) {
	expRev := 0
	if len(expectedRevision) > 0 && expectedRevision[0] > 0 {
		expRev = expectedRevision[0]
	}
	var updated *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		if err := r.lockTenantEnv(txCtx, cfg.TenantID, cfg.Environment); err != nil {
			return err
		}
		var err error
		updated, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET api_key_enc = CASE WHEN NULLIF($3, '') IS NOT NULL THEN $3 ELSE api_key_enc END,
			        api_key_last4 = CASE WHEN NULLIF($3, '') IS NOT NULL THEN NULLIF($4, '') ELSE api_key_last4 END,
			        webhook_secret_enc = CASE WHEN NULLIF($5, '') IS NOT NULL THEN $5 ELSE webhook_secret_enc END,
			        webhook_header = NULLIF($6, ''),
			        webhook_sig_encoding = $7,
			        webhook_sig_algo = $8,
			        allowed_ips = $9::cidr[],
			        enabled_methods = $10::text[],
			        gateway_fee_bearer = $11,
			        settlement_release_policy = $12,
			        auto_cancel_on_manual_pay = $13,
			        auto_cancel_on_edit = $14,
			        base_url_override = NULLIF($15, ''),
			        success_url = NULLIF($16, ''),
			        cancel_url = NULLIF($17, ''),
			        key_version = CASE WHEN NULLIF($3, '') IS NOT NULL OR NULLIF($5, '') IS NOT NULL THEN $18 ELSE key_version END,
			        lgpd_dpa_accepted_at = COALESCE(lgpd_dpa_accepted_at, $20),
			        intl_transfer_ack_at = COALESCE(intl_transfer_ack_at, $21),
			        tos_version = COALESCE(NULLIF($22, ''), tos_version),
			        revision = revision + 1,
			        updated_by = NULLIF($19, '')
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			    AND ($23 = 0 OR revision = $23)
			  RETURNING `+pgConfigSelectCols,
			cfg.ID, cfg.TenantID,
			cfg.APIKeyEnc, cfg.APIKeyLast4,
			cfg.WebhookSecretEnc,
			cfg.WebhookHeader, cfg.WebhookSigEncoding, cfg.WebhookSigAlgo,
			nonNilSlice(cfg.AllowedIPs), nonNilSlice(cfg.EnabledMethods),
			string(cfg.GatewayFeeBearer), string(cfg.SettlementReleasePolicy),
			cfg.AutoCancelOnManualPay, cfg.AutoCancelOnEdit,
			cfg.BaseURLOverride, cfg.SuccessURL, cfg.CancelURL,
			cfg.KeyVersion, cfg.UpdatedBy,
			cfg.LGPDDPAAcceptedAt, cfg.IntlTransferAckAt, cfg.ToSVersion,
			expRev,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				if expRev > 0 {
					var exists bool
					_ = r.db.QueryRow(
						txCtx,
						`SELECT EXISTS(SELECT 1 FROM financial.tenant_payment_gateways WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL)`,
						cfg.ID, cfg.TenantID,
					).Scan(&exists)
					if exists {
						return gc.ErrRevisionConflict
					}
				}
				return gc.ErrNotFound
			}
			return err
		}
		rot.GatewayConfigID = updated.ID
		rot.Revision = updated.Revision
		rot.KeyVersion = updated.KeyVersion
		rot.APIKeyLast4 = updated.APIKeyLast4
		return r.insertRotation(txCtx, rot)
	})
	return updated, err
}

func (r *PaymentGatewayRepository) RecordTestResult(ctx context.Context, tenantID, configID string, ok bool, errMsg string, at time.Time) error {
	return r.RecordTestResultWithLatency(ctx, tenantID, configID, ok, errMsg, nil, at)
}

func (r *PaymentGatewayRepository) RecordTestResultWithLatency(ctx context.Context, tenantID, configID string, ok bool, errMsg string, latencyMs *int, at time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET last_tested_at = $3,
			        last_test_ok = $4,
			        last_test_error = NULLIF($5, ''),
			        last_test_latency_ms = COALESCE($6, last_test_latency_ms)
			  WHERE tenant_id = $1::uuid AND id = $2::uuid AND deleted_at IS NULL`,
			tenantID, configID, at.UTC(), ok, strings.TrimSpace(errMsg), latencyMs,
		)
		return err
	})
}

// GatewayHealthMetrics holds per-gateway counts gathered in ONE CTE query
// (single connection against toca-financial's ServicePool max 2 conns).
type GatewayHealthMetrics struct {
	GatewayConfigID      string
	OpenChargesCount     int64
	Processed24h         int64
	Duplicate24h         int64
	Error24h             int64
	SignatureInvalid24h  int64
	IPBlocked24h         int64
	AmountMismatch24h    int64
	PendingActionsCount  int64
	ProcessingCount      int64
	StuckLeasesCount     int64
	FailedPermanentCount int64
	LastTestLatencyMs    *int
}

func (r *PaymentGatewayRepository) GetHealthMetrics(ctx context.Context, tenantID string, since, now time.Time) (map[string]GatewayHealthMetrics, error) {
	out := make(map[string]GatewayHealthMetrics)
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(
			txCtx,
			`WITH open_charges AS (
				SELECT gateway_config_id, COUNT(1)::bigint AS open_charges_count
				  FROM financial.charges
				 WHERE tenant_id = $1::uuid
				   AND deleted_at IS NULL
				   AND gateway_config_id IS NOT NULL
				   AND (metadata->>'status') IN ('PENDING', 'OVERDUE', 'PARTIALLY_PAID')
				 GROUP BY gateway_config_id
			),
			wh_24h AS (
				SELECT gateway_config_id,
				       COUNT(1) FILTER (WHERE status = 'processed')::bigint         AS processed_24h,
				       COUNT(1) FILTER (WHERE status = 'duplicate')::bigint         AS duplicate_24h,
				       COUNT(1) FILTER (WHERE status = 'error')::bigint             AS error_24h,
				       COUNT(1) FILTER (WHERE status = 'signature_invalid')::bigint AS signature_invalid_24h,
				       COUNT(1) FILTER (WHERE status = 'ip_blocked')::bigint        AS ip_blocked_24h,
				       COUNT(1) FILTER (WHERE status = 'amount_mismatch')::bigint   AS amount_mismatch_24h
				  FROM financial.payment_webhook_events
				 WHERE tenant_id = $1::uuid
				   AND gateway_config_id IS NOT NULL
				   AND received_at >= $2
				 GROUP BY gateway_config_id
			),
			pa_counts AS (
				SELECT gateway_config_id,
				       COUNT(1) FILTER (WHERE status = 'pending')::bigint                                     AS pa_pending,
				       COUNT(1) FILTER (WHERE status = 'processing')::bigint                                  AS pa_processing,
				       COUNT(1) FILTER (WHERE status = 'processing' AND lease_expires_at < $3)::bigint        AS pa_stuck,
				       COUNT(1) FILTER (WHERE status = 'failed_permanent')::bigint                            AS pa_failed
				  FROM financial.payment_gateway_pending_actions
				 WHERE tenant_id = $1::uuid
				   AND status IN ('pending', 'processing', 'failed_permanent')
				 GROUP BY gateway_config_id
			)
			SELECT g.id::text,
			       COALESCE(oc.open_charges_count, 0),
			       COALESCE(w.processed_24h, 0),
			       COALESCE(w.duplicate_24h, 0),
			       COALESCE(w.error_24h, 0),
			       COALESCE(w.signature_invalid_24h, 0),
			       COALESCE(w.ip_blocked_24h, 0),
			       COALESCE(w.amount_mismatch_24h, 0),
			       COALESCE(p.pa_pending, 0),
			       COALESCE(p.pa_processing, 0),
			       COALESCE(p.pa_stuck, 0),
			       COALESCE(p.pa_failed, 0),
			       g.last_test_latency_ms
			  FROM financial.tenant_payment_gateways g
			  LEFT JOIN open_charges oc ON oc.gateway_config_id = g.id
			  LEFT JOIN wh_24h       w  ON w.gateway_config_id  = g.id
			  LEFT JOIN pa_counts    p  ON p.gateway_config_id  = g.id
			 WHERE g.tenant_id = $1::uuid
			   AND g.deleted_at IS NULL`,
			tenantID, since.UTC(), now.UTC(),
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var m GatewayHealthMetrics
			if sErr := rows.Scan(
				&m.GatewayConfigID,
				&m.OpenChargesCount,
				&m.Processed24h, &m.Duplicate24h, &m.Error24h,
				&m.SignatureInvalid24h, &m.IPBlocked24h, &m.AmountMismatch24h,
				&m.PendingActionsCount, &m.ProcessingCount, &m.StuckLeasesCount, &m.FailedPermanentCount,
				&m.LastTestLatencyMs,
			); sErr != nil {
				return sErr
			}
			out[m.GatewayConfigID] = m
		}
		return rows.Err()
	})
	return out, err
}

func (r *PaymentGatewayRepository) MarkValidationStamp(ctx context.Context, tenantID, configID, column string, at time.Time) error {
	var expr string
	switch column {
	case "sandbox_validated_at":
		expr = "sandbox_validated_at = $3"
	case "duplicate_test_passed_at":
		expr = "duplicate_test_passed_at = $3"
	case "invalid_sig_test_passed_at":
		expr = "invalid_sig_test_passed_at = $3"
	case "last_simulated_at":
		expr = "last_simulated_at = $3"
	default:
		return fmt.Errorf("disallowed validation stamp column %q", column)
	}
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.tenant_payment_gateways SET `+expr+`
			  WHERE tenant_id = $1::uuid AND id = $2::uuid AND deleted_at IS NULL`,
			tenantID, configID, at.UTC(),
		)
		return err
	})
}

func (r *PaymentGatewayRepository) CountOpenChargesByGateway(ctx context.Context, tenantID, configID string) (int64, error) {
	var count int64
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		return r.db.QueryRow(
			txCtx,
			`SELECT COUNT(1) FROM financial.charges
			  WHERE tenant_id = $1::uuid AND gateway_config_id = $2::uuid
			    AND deleted_at IS NULL
			    AND (metadata->>'status') IN ('PENDING', 'OVERDUE', 'PARTIALLY_PAID')`,
			tenantID, configID,
		).Scan(&count)
	})
	return count, err
}

// DisableAtomic computes open-charge count inside lockTenantEnv + FOR UPDATE
// so concurrent payment-link emissions cannot cause a gateway with live charges
// to drop to 'disabled' and blackhole webhooks with HTTP 404.
func (r *PaymentGatewayRepository) DisableAtomic(ctx context.Context, tenantID, configID, actorID string, stepUpVerified bool) (*gc.Config, error) {
	var updated *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		cur, err := scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := r.lockTenantEnv(txCtx, tenantID, cur.Environment); err != nil {
			return err
		}
		cur, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  FOR UPDATE`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		var openCount int64
		if cErr := r.db.QueryRow(
			txCtx,
			`SELECT COUNT(1) FROM financial.charges
			  WHERE tenant_id = $1::uuid AND gateway_config_id = $2::uuid
			    AND deleted_at IS NULL
			    AND (metadata->>'status') IN ('PENDING', 'OVERDUE', 'PARTIALLY_PAID')`,
			tenantID, configID,
		).Scan(&openCount); cErr != nil {
			return cErr
		}
		target := gc.StatusDisabled
		if openCount > 0 {
			target = gc.StatusWebhookOnly
		}
		if err := gc.ValidateStatusTransition(cur.Status, target); err != nil {
			return err
		}
		updated, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET status = $3,
			        is_default = false,
			        revision = revision + 1,
			        updated_by = NULLIF($4, '')
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  RETURNING `+pgConfigSelectCols,
			configID, tenantID, string(target), actorID,
		).Scan)
		if err != nil {
			return err
		}
		changeType := "disabled"
		if target == gc.StatusWebhookOnly {
			changeType = "moved_to_webhook_only"
		}
		return r.insertRotation(txCtx, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: updated.ID,
			Revision:        updated.Revision,
			ChangeType:      changeType,
			KeyVersion:      updated.KeyVersion,
			APIKeyLast4:     updated.APIKeyLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
		})
	})
	return updated, err
}

func (r *PaymentGatewayRepository) DisableOrWebhookOnly(ctx context.Context, tenantID, configID string, target gc.Status, actorID string, stepUpVerified bool) (*gc.Config, error) {
	if target != gc.StatusWebhookOnly && target != gc.StatusDisabled {
		return nil, gc.ErrInvalidStateTransition
	}
	var updated *gc.Config
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		cur, err := scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := r.lockTenantEnv(txCtx, tenantID, cur.Environment); err != nil {
			return err
		}
		cur, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  FOR UPDATE`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := gc.ValidateStatusTransition(cur.Status, target); err != nil {
			return err
		}
		updated, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET status = $3,
			        is_default = false,
			        revision = revision + 1,
			        updated_by = NULLIF($4, '')
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  RETURNING `+pgConfigSelectCols,
			configID, tenantID, string(target), actorID,
		).Scan)
		if err != nil {
			return err
		}
		changeType := "disabled"
		if target == gc.StatusWebhookOnly {
			changeType = "moved_to_webhook_only"
		}
		return r.insertRotation(txCtx, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: updated.ID,
			Revision:        updated.Revision,
			ChangeType:      changeType,
			KeyVersion:      updated.KeyVersion,
			APIKeyLast4:     updated.APIKeyLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
		})
	})
	return updated, err
}

func (r *PaymentGatewayRepository) SoftDelete(ctx context.Context, tenantID, configID, actorID string, stepUpVerified bool) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		cur, err := scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if err := r.lockTenantEnv(txCtx, tenantID, cur.Environment); err != nil {
			return err
		}
		cur, err = scanPGConfig(r.db.QueryRow(
			txCtx,
			`SELECT `+pgConfigSelectCols+` FROM financial.tenant_payment_gateways
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  FOR UPDATE`,
			configID, tenantID,
		).Scan)
		if err != nil {
			if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
				return gc.ErrNotFound
			}
			return err
		}
		if cur.Status != gc.StatusDraft && cur.Status != gc.StatusDisabled {
			return gc.ErrInvalidStateTransition
		}
		var newRev int
		if err := r.db.QueryRow(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET deleted_at = now(), is_default = false, revision = revision + 1, updated_by = NULLIF($3, '')
			  WHERE id = $1::uuid AND tenant_id = $2::uuid AND deleted_at IS NULL
			  RETURNING revision`,
			configID, tenantID, actorID,
		).Scan(&newRev); err != nil {
			return err
		}
		return r.insertRotation(txCtx, gc.Rotation{
			TenantID:        tenantID,
			GatewayConfigID: cur.ID,
			Revision:        newRev,
			ChangeType:      "deleted",
			KeyVersion:      cur.KeyVersion,
			APIKeyLast4:     cur.APIKeyLast4,
			ActorID:         actorID,
			StepUpVerified:  stepUpVerified,
		})
	})
}

func (r *PaymentGatewayRepository) insertRotation(ctx context.Context, rot gc.Rotation) error {
	_, err := r.db.Exec(
		ctx,
		`INSERT INTO financial.payment_gateway_credential_rotations (
			tenant_id, gateway_config_id, revision, change_type,
			key_version, api_key_last4, actor_id, step_up_verified, note
		) VALUES ($1::uuid, $2::uuid, $3, $4, $5, NULLIF($6, ''), $7, $8, NULLIF($9, ''))`,
		rot.TenantID, rot.GatewayConfigID, rot.Revision, rot.ChangeType,
		rot.KeyVersion, rot.APIKeyLast4, rot.ActorID, rot.StepUpVerified, rot.Note,
	)
	return err
}

func nonNilSlice(in []string) []string {
	if in == nil {
		return []string{}
	}
	return in
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
