package repositories

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
)

// PaymentWebhookEvent maps to financial.payment_webhook_events.
type PaymentWebhookEvent struct {
	ID                string     `json:"id"`
	TenantID          string     `json:"-"`
	GatewayConfigID   string     `json:"gateway_config_id,omitempty"`
	Provider          string     `json:"provider"`
	Environment       string     `json:"environment"`
	ExternalEventID   string     `json:"external_event_id,omitempty"`
	ExternalID        string     `json:"external_id,omitempty"`
	ChargeID          string     `json:"charge_id,omitempty"`
	EventType         string     `json:"event_type"`
	PaymentMethodUsed string     `json:"payment_method_used,omitempty"`
	AmountCents       *int64     `json:"amount_cents,omitempty"`
	GatewayFeeCents   *int64     `json:"gateway_fee_cents,omitempty"`
	Status            string     `json:"status"`
	HTTPStatus        int        `json:"http_status"`
	SourceIP          string     `json:"source_ip,omitempty"`
	ErrorCode         string     `json:"error_code,omitempty"`
	ErrorMsg          string     `json:"error_msg,omitempty"`
	IsSimulated       bool       `json:"is_simulated"`
	AttemptCount      int        `json:"attempt_count"`
	LeaseExpiresAt    *time.Time `json:"lease_expires_at,omitempty"`
	ReprocessedFromID string          `json:"reprocessed_from_id,omitempty"`
	PayloadSanitized  json.RawMessage `json:"payload_sanitized,omitempty"`
	ReceivedAt        time.Time       `json:"received_at"`
	ProcessedAt       *time.Time `json:"processed_at,omitempty"`
}

type WebhookEventFilter struct {
	Status      string
	Environment string
	Provider        string
	ChargeID        string
	GatewayConfigID string
	Limit           int
	Cursor      string
}

type PaymentWebhookEventRepository struct {
	db *database.PostgresDB
}

func NewPaymentWebhookEventRepository(db *database.PostgresDB) *PaymentWebhookEventRepository {
	return &PaymentWebhookEventRepository{db: db}
}

// ErrInvalidChargeIDFilter indicates a malformed UUID was supplied to charge_id filter.
var ErrInvalidChargeIDFilter = errors.New("invalid charge_id filter: must be a valid UUID")

// Claim atomically inserts a webhook delivery row in 'processing' status.
// Partial unique indexes uq_pwe_claim and uq_pwe_fallback_payment_claim block
// concurrent duplicate processing across replicas. Expired 'processing' leases
// are reclaimed atomically before classifying a collision as a duplicate.
func (r *PaymentWebhookEventRepository) Claim(ctx context.Context, evt *PaymentWebhookEvent) (string, bool, error) {
	if r == nil || r.db == nil {
		return "", false, errors.New("webhook event repository not initialized")
	}
	if strings.TrimSpace(evt.TenantID) == "" {
		return "", false, errors.New("tenant_id is required")
	}
	id := evt.ID
	if strings.TrimSpace(id) == "" {
		id = uuid.NewString()
	}
	env := normalizeWebhookEnv(evt.Environment)
	now := time.Now().UTC()
	lease := now.Add(60 * time.Second)
	var insertedID string
	var isDup bool
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		qErr := r.db.QueryRow(
			txCtx,
			`INSERT INTO financial.payment_webhook_events (
				id, tenant_id, gateway_config_id, provider, environment,
				external_event_id, external_id, charge_id, event_type,
				payment_method_used, amount_cents, gateway_fee_cents,
				status, http_status, source_ip, is_simulated,
				lease_expires_at, reprocessed_from_id, payload_sanitized
			) VALUES (
				$1::uuid, $2::uuid, NULLIF($3, '')::uuid, $4, $5,
				NULLIF($6, ''), NULLIF($7, ''), NULLIF($8, '')::uuid, $9,
				NULLIF($10, ''), $11, $12,
				'processing', 200, NULLIF($13, ''), $14,
				$15, NULLIF($16, '')::uuid, $17::jsonb
			)
			ON CONFLICT DO NOTHING
			RETURNING id::text`,
			id, evt.TenantID, evt.GatewayConfigID, evt.Provider, env,
			evt.ExternalEventID, evt.ExternalID, validUUIDOrEmpty(evt.ChargeID), evt.EventType,
			evt.PaymentMethodUsed, evt.AmountCents, evt.GatewayFeeCents,
			evt.SourceIP, evt.IsSimulated,
			lease, validUUIDOrEmpty(evt.ReprocessedFromID), nullableJSONB(evt.PayloadSanitized),
		).Scan(&insertedID)
		if qErr == nil {
			return nil
		}
		if database.IsNoRows(qErr) || errors.Is(qErr, sql.ErrNoRows) {
			// Reclaim expired 'processing' lease so a replica crash mid-flight
			// does not permanently discard subsequent PSP retries as duplicates.
			var reclaimErr error
			if extEvtID := strings.TrimSpace(evt.ExternalEventID); extEvtID != "" {
				reclaimErr = r.db.QueryRow(
					txCtx,
					`UPDATE financial.payment_webhook_events
					    SET attempt_count = attempt_count + 1,
					        lease_expires_at = $6,
					        source_ip = COALESCE(NULLIF($7, ''), source_ip)
					  WHERE tenant_id = $1::uuid
					    AND provider = $2
					    AND environment = $3
					    AND is_simulated = $4
					    AND external_event_id = $5
					    AND status = 'processing'
					    AND lease_expires_at < $8
					RETURNING id::text`,
					evt.TenantID, evt.Provider, env, evt.IsSimulated, extEvtID,
					lease, evt.SourceIP, now,
				).Scan(&insertedID)
			} else if extID := strings.TrimSpace(evt.ExternalID); extID != "" &&
				(evt.EventType == "payment.confirmed" || evt.EventType == "payment.refunded") {
				reclaimErr = r.db.QueryRow(
					txCtx,
					`UPDATE financial.payment_webhook_events
					    SET attempt_count = attempt_count + 1,
					        lease_expires_at = $7,
					        source_ip = COALESCE(NULLIF($8, ''), source_ip)
					  WHERE tenant_id = $1::uuid
					    AND provider = $2
					    AND environment = $3
					    AND is_simulated = $4
					    AND external_event_id IS NULL
					    AND external_id = $5
					    AND event_type = $6
					    AND status = 'processing'
					    AND lease_expires_at < $9
					RETURNING id::text`,
					evt.TenantID, evt.Provider, env, evt.IsSimulated, extID, evt.EventType,
					lease, evt.SourceIP, now,
				).Scan(&insertedID)
			} else {
				reclaimErr = sql.ErrNoRows
			}
			if reclaimErr == nil {
				return nil
			}
			if !database.IsNoRows(reclaimErr) && !errors.Is(reclaimErr, sql.ErrNoRows) {
				return reclaimErr
			}

			isDup = true
			dupID := uuid.NewString()
			_, dupErr := r.db.Exec(
				txCtx,
				`INSERT INTO financial.payment_webhook_events (
					id, tenant_id, gateway_config_id, provider, environment,
					external_event_id, external_id, charge_id, event_type,
					payment_method_used, amount_cents, gateway_fee_cents,
					status, http_status, source_ip, is_simulated,
					payload_sanitized, processed_at
				) VALUES (
					$1::uuid, $2::uuid, NULLIF($3, '')::uuid, $4, $5,
					NULLIF($6, ''), NULLIF($7, ''), NULLIF($8, '')::uuid, $9,
					NULLIF($10, ''), $11, $12,
					'duplicate', 200, NULLIF($13, ''), $14,
					$15::jsonb, $16
				)`,
				dupID, evt.TenantID, evt.GatewayConfigID, evt.Provider, env,
				evt.ExternalEventID, evt.ExternalID, validUUIDOrEmpty(evt.ChargeID), evt.EventType,
				evt.PaymentMethodUsed, evt.AmountCents, evt.GatewayFeeCents,
				evt.SourceIP, evt.IsSimulated,
				nullableJSONB(evt.PayloadSanitized), now,
			)
			if dupErr != nil {
				return dupErr
			}
			insertedID = dupID
			return nil
		}
		return qErr
	})
	return insertedID, isDup, err
}

// RecordEvent appends a non-claimed audit row (signature_invalid, ip_blocked,
// tenant_mismatch, environment_mismatch, ignored, error).
func (r *PaymentWebhookEventRepository) RecordEvent(ctx context.Context, evt *PaymentWebhookEvent) error {
	if r == nil || r.db == nil || strings.TrimSpace(evt.TenantID) == "" {
		return nil
	}
	id := evt.ID
	if strings.TrimSpace(id) == "" {
		id = uuid.NewString()
	}
	env := normalizeWebhookEnv(evt.Environment)
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`INSERT INTO financial.payment_webhook_events (
				id, tenant_id, gateway_config_id, provider, environment,
				external_event_id, external_id, charge_id, event_type,
				payment_method_used, amount_cents, gateway_fee_cents,
				status, http_status, source_ip, error_code, error_msg,
				is_simulated, payload_sanitized, processed_at
			) VALUES (
				$1::uuid, $2::uuid, NULLIF($3, '')::uuid, $4, $5,
				NULLIF($6, ''), NULLIF($7, ''), NULLIF($8, '')::uuid, $9,
				NULLIF($10, ''), $11, $12,
				$13, $14, NULLIF($15, ''), NULLIF($16, ''), NULLIF($17, ''),
				$18, $19::jsonb, $20
			)`,
			id, evt.TenantID, evt.GatewayConfigID, evt.Provider, env,
			evt.ExternalEventID, evt.ExternalID, validUUIDOrEmpty(evt.ChargeID), evt.EventType,
			evt.PaymentMethodUsed, evt.AmountCents, evt.GatewayFeeCents,
			evt.Status, evt.HTTPStatus, evt.SourceIP, evt.ErrorCode, evt.ErrorMsg,
			evt.IsSimulated, nullableJSONB(evt.PayloadSanitized), evt.ProcessedAt,
		)
		return err
	})
}

func (r *PaymentWebhookEventRepository) UpdateStatus(ctx context.Context, tenantID, id, status string, httpStatus int, errorCode, errorMsg string, processedAt *time.Time) error {
	if r == nil || r.db == nil || strings.TrimSpace(id) == "" {
		return nil
	}
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.payment_webhook_events
			    SET status = $3,
			        http_status = $4,
			        error_code = NULLIF($5, ''),
			        error_msg = NULLIF($6, ''),
			        lease_expires_at = NULL,
			        processed_at = $7
			  WHERE tenant_id = $1::uuid AND id = $2::uuid AND status = 'processing'`,
			tenantID, id, status, httpStatus, errorCode, errorMsg, processedAt,
		)
		return err
	})
}

func (r *PaymentWebhookEventRepository) TouchGatewayWebhookStatus(ctx context.Context, tenantID, gatewayConfigID, status string, at time.Time) error {
	if r == nil || r.db == nil || strings.TrimSpace(gatewayConfigID) == "" {
		return nil
	}
	return r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		_, err := r.db.Exec(
			txCtx,
			`UPDATE financial.tenant_payment_gateways
			    SET last_webhook_at = $3,
			        last_webhook_status = $4
			  WHERE tenant_id = $1::uuid AND id = $2::uuid`,
			tenantID, gatewayConfigID, at.UTC(), status,
		)
		return err
	})
}

// ListByTenantCursor returns webhook events ordered deterministically by
// (received_at DESC, id DESC) using keyset pagination.
func (r *PaymentWebhookEventRepository) ListByTenantCursor(ctx context.Context, tenantID string, filter WebhookEventFilter) ([]*PaymentWebhookEvent, string, error) {
	if r == nil || r.db == nil || strings.TrimSpace(tenantID) == "" {
		return nil, "", errors.New("tenant_id is required")
	}
	limit := filter.Limit
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	where := []string{"tenant_id = $1::uuid"}
	args := []any{tenantID}
	argN := 2

	if v := strings.TrimSpace(filter.Status); v != "" {
		where = append(where, fmt.Sprintf("status = $%d", argN))
		args = append(args, v)
		argN++
	}
	if v := strings.TrimSpace(filter.Environment); v != "" {
		where = append(where, fmt.Sprintf("environment = $%d", argN))
		args = append(args, v)
		argN++
	}
	if v := strings.TrimSpace(filter.Provider); v != "" {
		where = append(where, fmt.Sprintf("provider = $%d", argN))
		args = append(args, v)
		argN++
	}
	if raw := strings.TrimSpace(filter.ChargeID); raw != "" {
		v := validUUIDOrEmpty(raw)
		if v == "" {
			return nil, "", ErrInvalidChargeIDFilter
		}
		where = append(where, fmt.Sprintf("charge_id = $%d::uuid", argN))
		args = append(args, v)
		argN++
	}
	if raw := strings.TrimSpace(filter.GatewayConfigID); raw != "" {
		v := validUUIDOrEmpty(raw)
		if v == "" {
			return nil, "", errors.New("invalid gateway_config_id filter: must be a valid UUID")
		}
		where = append(where, fmt.Sprintf("gateway_config_id = $%d::uuid", argN))
		args = append(args, v)
		argN++
	}
	if curTime, curID, ok := decodeWebhookCursor(filter.Cursor); ok {
		where = append(where, fmt.Sprintf("(received_at, id) < ($%d, $%d::uuid)", argN, argN+1))
		args = append(args, curTime, curID)
		argN += 2
	}
	args = append(args, limit+1)
	query := fmt.Sprintf(`
		SELECT id::text, tenant_id::text, COALESCE(gateway_config_id::text, ''), provider, environment,
		       COALESCE(external_event_id, ''), COALESCE(external_id, ''), COALESCE(charge_id::text, ''),
		       event_type, COALESCE(payment_method_used, ''), amount_cents, gateway_fee_cents,
		       status, http_status, COALESCE(source_ip, ''), COALESCE(error_code, ''), COALESCE(error_msg, ''),
		       is_simulated, attempt_count, lease_expires_at, COALESCE(reprocessed_from_id::text, ''),
		       payload_sanitized, received_at, processed_at
		  FROM financial.payment_webhook_events
		 WHERE %s
		 ORDER BY received_at DESC, id DESC
		 LIMIT $%d`, strings.Join(where, " AND "), argN)

	out := make([]*PaymentWebhookEvent, 0)
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(txCtx, query, args...)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var e PaymentWebhookEvent
			var payloadBytes []byte
			if sErr := rows.Scan(
				&e.ID, &e.TenantID, &e.GatewayConfigID, &e.Provider, &e.Environment,
				&e.ExternalEventID, &e.ExternalID, &e.ChargeID,
				&e.EventType, &e.PaymentMethodUsed, &e.AmountCents, &e.GatewayFeeCents,
				&e.Status, &e.HTTPStatus, &e.SourceIP, &e.ErrorCode, &e.ErrorMsg,
				&e.IsSimulated, &e.AttemptCount, &e.LeaseExpiresAt, &e.ReprocessedFromID,
				&payloadBytes, &e.ReceivedAt, &e.ProcessedAt,
			); sErr != nil {
				return sErr
			}
			if len(payloadBytes) > 0 {
				e.PayloadSanitized = json.RawMessage(payloadBytes)
			}
			out = append(out, &e)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, "", err
	}
	nextCursor := ""
	if len(out) > limit {
		last := out[limit-1]
		out = out[:limit]
		nextCursor = encodeWebhookCursor(last.ReceivedAt, last.ID)
	}
	return out, nextCursor, nil
}

// PaymentTimelineEntry is the minimal, non-secret charge payment timeline
// exposed to operators with charges:read (no source_ip, payload_sanitized, or raw error_msg).
type PaymentTimelineEntry struct {
	ID                string    `json:"id"`
	EventType         string    `json:"event_type"`
	Status            string    `json:"status"`
	PaymentMethodUsed string    `json:"payment_method_used,omitempty"`
	AmountCents       *int64    `json:"amount_cents,omitempty"`
	GatewayFeeCents   *int64    `json:"gateway_fee_cents,omitempty"`
	IsSimulated       bool      `json:"is_simulated"`
	ReceivedAt        time.Time `json:"received_at"`
}

func (r *PaymentWebhookEventRepository) ListChargeTimeline(ctx context.Context, tenantID, chargeID string, limit int) ([]PaymentTimelineEntry, error) {
	if r == nil || r.db == nil {
		return []PaymentTimelineEntry{}, nil
	}
	cid := validUUIDOrEmpty(chargeID)
	if cid == "" {
		return nil, ErrInvalidChargeIDFilter
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	out := make([]PaymentTimelineEntry, 0)
	err := r.db.RunInServiceContext(ctx, func(txCtx context.Context) error {
		rows, qErr := r.db.Query(
			txCtx,
			`SELECT id::text, event_type, status, COALESCE(payment_method_used, ''),
			        amount_cents, gateway_fee_cents, is_simulated, received_at
			   FROM financial.payment_webhook_events
			  WHERE tenant_id = $1::uuid AND charge_id = $2::uuid
			  ORDER BY received_at DESC, id DESC
			  LIMIT $3`,
			tenantID, cid, limit,
		)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var e PaymentTimelineEntry
			if sErr := rows.Scan(
				&e.ID, &e.EventType, &e.Status, &e.PaymentMethodUsed,
				&e.AmountCents, &e.GatewayFeeCents, &e.IsSimulated, &e.ReceivedAt,
			); sErr != nil {
				return sErr
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

func encodeWebhookCursor(ts time.Time, id string) string {
	raw := ts.UTC().Format(time.RFC3339Nano) + "|" + id
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeWebhookCursor(cursor string) (time.Time, string, bool) {
	if strings.TrimSpace(cursor) == "" {
		return time.Time{}, "", false
	}
	decoded, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(cursor))
	if err != nil {
		return time.Time{}, "", false
	}
	parts := strings.SplitN(string(decoded), "|", 2)
	if len(parts) != 2 {
		return time.Time{}, "", false
	}
	ts, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		return time.Time{}, "", false
	}
	if _, err := uuid.Parse(parts[1]); err != nil {
		return time.Time{}, "", false
	}
	return ts.UTC(), parts[1], true
}

func normalizeWebhookEnv(env string) string {
	switch strings.ToLower(strings.TrimSpace(env)) {
	case "sandbox":
		return "sandbox"
	default:
		return "production"
	}
}

func validUUIDOrEmpty(s string) string {
	s = strings.TrimSpace(s)
	if _, err := uuid.Parse(s); err != nil {
		return ""
	}
	return s
}

func nullableJSONB(raw []byte) any {
	if len(raw) == 0 {
		return nil
	}
	return string(raw)
}
