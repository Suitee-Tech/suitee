package repositories

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/database"
)

var (
	ErrPendingActionNotFound      = errors.New("pending gateway action not found")
	ErrPendingActionNotRetryable  = errors.New("pending gateway action is not in failed_permanent state")
	ErrPendingActionAlreadyQueued = errors.New("an open pending action already exists for this external link")
)

// PendingGatewayAction represents a row in financial.payment_gateway_pending_actions.
type PendingGatewayAction struct {
	ID               string     `json:"id"`
	TenantID         string     `json:"-"`
	GatewayConfigID  string     `json:"gateway_config_id"`
	ChargeID         string     `json:"charge_id"`
	ExternalID       string     `json:"-"`
	Action           string     `json:"action"`
	Status           string     `json:"status"`
	Attempts         int        `json:"attempts"`
	MaxAttempts      int        `json:"max_attempts"`
	ManualRetryCount int        `json:"manual_retry_count,omitempty"`
	LastError        string     `json:"last_error,omitempty"`
	NextRetryAt      *time.Time `json:"next_retry_at,omitempty"`
	UpdatedAt        *time.Time `json:"updated_at,omitempty"`
}

type PaymentGatewayPendingActionsRepository struct {
	db *database.PostgresDB
}

func NewPaymentGatewayPendingActionsRepository(db *database.PostgresDB) *PaymentGatewayPendingActionsRepository {
	return &PaymentGatewayPendingActionsRepository{db: db}
}

// EnqueueCancelPaymentLink durably records an asynchronous cancel_payment_link
// request. Duplicate open requests for (tenant, gateway_config, external_id, action)
// collapse safely via uq_pg_pending_actions_open.
func (r *PaymentGatewayPendingActionsRepository) EnqueueCancelPaymentLink(ctx context.Context, tenantID, gatewayConfigID, chargeID, externalID string) error {
	if r == nil || r.db == nil {
		return errors.New("pending actions repository not initialized")
	}
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(gatewayConfigID) == "" ||
		strings.TrimSpace(chargeID) == "" || strings.TrimSpace(externalID) == "" {
		return nil
	}
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`INSERT INTO financial.payment_gateway_pending_actions (
				tenant_id, gateway_config_id, charge_id, external_id, action, status
			) VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'cancel_payment_link', 'pending')
			ON CONFLICT DO NOTHING`,
			tenantID, gatewayConfigID, chargeID, strings.TrimSpace(externalID),
		)
		return err
	})
}

// PromoteStuckLeases transitions expired 'processing' rows that already reached
// max_attempts straight to 'failed_permanent' so they never remain stranded.
func (r *PaymentGatewayPendingActionsRepository) PromoteStuckLeases(ctx context.Context, now time.Time) (int64, error) {
	if r == nil || r.db == nil {
		return 0, nil
	}
	var affected int64
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		tag, uErr := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'failed_permanent',
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        last_error = COALESCE(NULLIF(last_error, ''), 'worker lease expired on final attempt'),
			        updated_at = $1
			  WHERE status = 'processing'
			    AND lease_expires_at < $1
			    AND attempts >= max_attempts
			    AND last_manual_retry_at IS NULL`,
			now.UTC(),
		)
		if uErr != nil {
			return uErr
		}
		affected, uErr = tag.RowsAffected()
		return uErr
	})
	return affected, err
}

// ClaimDue leases up to limit due pending actions (or stale processing leases)
// in a short transaction using FOR UPDATE SKIP LOCKED.
func (r *PaymentGatewayPendingActionsRepository) ClaimDue(ctx context.Context, workerID string, limit int, lease time.Duration, now time.Time) ([]PendingGatewayAction, error) {
	if limit <= 0 {
		limit = 10
	}
	if lease <= 0 {
		lease = 60 * time.Second
	}
	var out []PendingGatewayAction
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(
			txCtx,
			`WITH due AS (
				SELECT id
				  FROM financial.payment_gateway_pending_actions
				 WHERE (
				       (status = 'pending' AND next_retry_at <= $1 AND (attempts < max_attempts OR last_manual_retry_at IS NOT NULL))
				       OR (status = 'processing' AND lease_expires_at < $1 AND (attempts < max_attempts OR last_manual_retry_at IS NOT NULL))
				   )
				 ORDER BY next_retry_at ASC, id ASC
				 LIMIT $2
				 FOR UPDATE SKIP LOCKED
			)
			UPDATE financial.payment_gateway_pending_actions p
			   SET status = 'processing',
			       attempts = CASE WHEN p.attempts < p.max_attempts THEN p.attempts + 1 ELSE p.attempts END,
			       last_manual_retry_at = NULL,
			       locked_by = $3,
			       lease_expires_at = $4,
			       updated_at = $1
			  FROM due
			 WHERE p.id = due.id
			RETURNING p.id::text, p.tenant_id::text, p.gateway_config_id::text, p.charge_id::text,
			          p.external_id, p.action, p.status, p.attempts, p.max_attempts,
			          COALESCE(p.manual_retry_count, 0), COALESCE(p.last_error, '')`,
			now.UTC(), limit, workerID, now.UTC().Add(lease),
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var a PendingGatewayAction
			if sErr := rows.Scan(
				&a.ID, &a.TenantID, &a.GatewayConfigID, &a.ChargeID,
				&a.ExternalID, &a.Action, &a.Status, &a.Attempts, &a.MaxAttempts,
				&a.ManualRetryCount, &a.LastError,
			); sErr != nil {
				return sErr
			}
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}

func (r *PaymentGatewayPendingActionsRepository) MarkCompleted(ctx context.Context, tenantID, id string, now time.Time) error {
	return r.markCompletedWithOwner(ctx, tenantID, id, "", now)
}

func (r *PaymentGatewayPendingActionsRepository) MarkCompletedFenced(ctx context.Context, tenantID, id, workerID string, now time.Time) error {
	return r.markCompletedWithOwner(ctx, tenantID, id, workerID, now)
}

func (r *PaymentGatewayPendingActionsRepository) markCompletedWithOwner(ctx context.Context, tenantID, id, workerID string, now time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'completed',
			        completed_at = $3,
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        last_error = NULL,
			        updated_at = $3
			  WHERE tenant_id = $1::uuid AND id = $2::uuid
			    AND ($4 = '' OR (status = 'processing' AND locked_by = $4))`,
			tenantID, id, now.UTC(), workerID,
		)
		return err
	})
}

func (r *PaymentGatewayPendingActionsRepository) MarkNotSupportedFenced(ctx context.Context, tenantID, id, workerID, note string, now time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'not_supported',
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        last_error = NULLIF($4, ''),
			        updated_at = $3
			  WHERE tenant_id = $1::uuid AND id = $2::uuid
			    AND ($5 = '' OR (status = 'processing' AND locked_by = $5))`,
			tenantID, id, now.UTC(), note, workerID,
		)
		return err
	})
}

func (r *PaymentGatewayPendingActionsRepository) MarkRetry(ctx context.Context, tenantID, id, lastErr string, nextRetryAt time.Time) error {
	return r.markRetryWithOwner(ctx, tenantID, id, "", lastErr, nextRetryAt)
}

func (r *PaymentGatewayPendingActionsRepository) MarkRetryFenced(ctx context.Context, tenantID, id, workerID, lastErr string, nextRetryAt time.Time) error {
	return r.markRetryWithOwner(ctx, tenantID, id, workerID, lastErr, nextRetryAt)
}

func (r *PaymentGatewayPendingActionsRepository) markRetryWithOwner(ctx context.Context, tenantID, id, workerID, lastErr string, nextRetryAt time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'pending',
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        last_error = NULLIF($3, ''),
			        next_retry_at = $4,
			        updated_at = now()
			  WHERE tenant_id = $1::uuid AND id = $2::uuid
			    AND ($5 = '' OR (status = 'processing' AND locked_by = $5))`,
			tenantID, id, lastErr, nextRetryAt.UTC(), workerID,
		)
		return err
	})
}

func (r *PaymentGatewayPendingActionsRepository) MarkFailedPermanent(ctx context.Context, tenantID, id, lastErr string) error {
	return r.markFailedPermanentWithOwner(ctx, tenantID, id, "", lastErr)
}

func (r *PaymentGatewayPendingActionsRepository) MarkFailedPermanentFenced(ctx context.Context, tenantID, id, workerID, lastErr string) error {
	return r.markFailedPermanentWithOwner(ctx, tenantID, id, workerID, lastErr)
}

func (r *PaymentGatewayPendingActionsRepository) markFailedPermanentWithOwner(ctx context.Context, tenantID, id, workerID, lastErr string) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'failed_permanent',
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        last_error = NULLIF($3, ''),
			        updated_at = now()
			  WHERE tenant_id = $1::uuid AND id = $2::uuid
			    AND ($4 = '' OR (status = 'processing' AND locked_by = $4))`,
			tenantID, id, lastErr, workerID,
		)
		return err
	})
}

func (r *PaymentGatewayPendingActionsRepository) GetByID(ctx context.Context, tenantID, id string) (*PendingGatewayAction, error) {
	var a PendingGatewayAction
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		return r.db.QueryRow(
			txCtx,
			`SELECT id::text, tenant_id::text, gateway_config_id::text, charge_id::text,
			        external_id, action, status, attempts, max_attempts,
			        COALESCE(manual_retry_count, 0), COALESCE(last_error, ''),
			        next_retry_at, updated_at
			   FROM financial.payment_gateway_pending_actions
			  WHERE tenant_id = $1::uuid AND id = $2::uuid`,
			tenantID, id,
		).Scan(
			&a.ID, &a.TenantID, &a.GatewayConfigID, &a.ChargeID,
			&a.ExternalID, &a.Action, &a.Status, &a.Attempts, &a.MaxAttempts,
			&a.ManualRetryCount, &a.LastError, &a.NextRetryAt, &a.UpdatedAt,
		)
	})
	if err != nil {
		if database.IsNoRows(err) || errors.Is(err, sql.ErrNoRows) {
			return nil, ErrPendingActionNotFound
		}
		return nil, err
	}
	return &a, nil
}

// RetryFailedPermanent safely re-queues a failed_permanent action without
// erasing historical attempts or violating CHECK (attempts <= max_attempts <= 10).
func (r *PaymentGatewayPendingActionsRepository) RetryFailedPermanent(ctx context.Context, tenantID, id, actorID string, now time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		tag, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'pending',
			        next_retry_at = $3,
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        manual_retry_count = manual_retry_count + 1,
			        last_manual_retry_at = $3,
			        last_manual_retry_by = NULLIF($4, ''),
			        updated_at = $3
			  WHERE tenant_id = $1::uuid
			    AND id = $2::uuid
			    AND status = 'failed_permanent'`,
			tenantID, id, now.UTC(), actorID,
		)
		if err != nil {
			if strings.Contains(err.Error(), "23505") || strings.Contains(strings.ToLower(err.Error()), "duplicate key") {
				return ErrPendingActionAlreadyQueued
			}
			return err
		}
		if rows, rErr := tag.RowsAffected(); rErr != nil {
			return rErr
		} else if rows == 0 {
			return ErrPendingActionNotRetryable
		}
		return nil
	})
}

func (r *PaymentGatewayPendingActionsRepository) ResolveManual(ctx context.Context, tenantID, id, actorID, note string, now time.Time) error {
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		tag, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_gateway_pending_actions
			    SET status = 'resolved_manual',
			        locked_by = NULL,
			        lease_expires_at = NULL,
			        resolved_by = NULLIF($3, ''),
			        resolved_at = $4,
			        resolution_note = NULLIF($5, ''),
			        updated_at = $4
			  WHERE tenant_id = $1::uuid
			    AND id = $2::uuid
			    AND status = 'failed_permanent'`,
			tenantID, id, actorID, now.UTC(), strings.TrimSpace(note),
		)
		if err != nil {
			return err
		}
		if rows, rErr := tag.RowsAffected(); rErr != nil {
			return rErr
		} else if rows == 0 {
			return ErrPendingActionNotRetryable
		}
		return nil
	})
}

func (r *PaymentGatewayPendingActionsRepository) ListRecentByTenant(ctx context.Context, tenantID string, limit int) ([]PendingGatewayAction, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	out := make([]PendingGatewayAction, 0)
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(
			txCtx,
			`SELECT id::text, gateway_config_id::text, charge_id::text, action, status,
			        attempts, max_attempts, COALESCE(manual_retry_count, 0),
			        COALESCE(last_error, ''), next_retry_at, updated_at
			   FROM financial.payment_gateway_pending_actions
			  WHERE tenant_id = $1::uuid
			    AND status IN ('pending', 'processing', 'failed_permanent')
			  ORDER BY CASE status WHEN 'failed_permanent' THEN 0 WHEN 'processing' THEN 1 ELSE 2 END,
			           updated_at DESC
			  LIMIT $2`,
			tenantID, limit,
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var a PendingGatewayAction
			if sErr := rows.Scan(
				&a.ID, &a.GatewayConfigID, &a.ChargeID, &a.Action, &a.Status,
				&a.Attempts, &a.MaxAttempts, &a.ManualRetryCount,
				&a.LastError, &a.NextRetryAt, &a.UpdatedAt,
			); sErr != nil {
				return sErr
			}
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}
