package repositories

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca/pkg/database"
)

type propertyHistoryPostgresRepository struct {
	db *database.PostgresDB
}

func NewPropertyHistoryPostgresRepository(db *database.PostgresDB) PropertyHistoryRepository {
	return &propertyHistoryPostgresRepository{db: db}
}

func nullableUUIDString(v string) any {
	v = strings.TrimSpace(v)
	if v == "" {
		return nil
	}
	if _, err := uuid.Parse(v); err != nil {
		return nil
	}
	return v
}

func (r *propertyHistoryPostgresRepository) RecordPriceChange(ctx context.Context, entry *property.PriceHistoryEntry) error {
	if entry == nil || strings.TrimSpace(entry.TenantID) == "" || strings.TrimSpace(entry.PropertyID) == "" {
		return fmt.Errorf("tenant_id and property_id are required")
	}
	if entry.ID == "" {
		entry.ID = uuid.NewString()
	}
	if entry.Currency == "" {
		entry.Currency = "BRL"
	}
	if entry.Source == "" {
		entry.Source = "manual"
	}
	if entry.RecordedAt.IsZero() {
		entry.RecordedAt = time.Now().UTC()
	}

	var prevAmt any
	if entry.PreviousAmount != nil {
		prevAmt = *entry.PreviousAmount
	}
	var deltaPct any
	if entry.DeltaPct != nil {
		deltaPct = *entry.DeltaPct
	}

	_, err := r.db.ExecContext(ctx, `
		INSERT INTO core.property_price_history (
			id, tenant_id, property_id, price_kind, previous_amount, new_amount,
			delta_amount, delta_pct, currency, source, changed_by, changed_by_name, notes, recorded_at
		) VALUES (
			$1, $2, $3, $4, $5, $6,
			$7, $8, $9, $10, $11, NULLIF($12, ''), NULLIF($13, ''), $14
		)
	`,
		entry.ID,
		entry.TenantID,
		entry.PropertyID,
		string(entry.PriceKind),
		prevAmt,
		entry.NewAmount,
		entry.DeltaAmount,
		deltaPct,
		entry.Currency,
		entry.Source,
		nullableUUIDString(entry.ChangedBy),
		strings.TrimSpace(entry.ChangedByName),
		strings.TrimSpace(entry.Notes),
		entry.RecordedAt,
	)
	return err
}

func (r *propertyHistoryPostgresRepository) ListPriceHistory(ctx context.Context, tenantID, propertyID string) ([]*property.PriceHistoryEntry, error) {
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(propertyID) == "" {
		return []*property.PriceHistoryEntry{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT
			id::text,
			tenant_id::text,
			property_id::text,
			price_kind,
			previous_amount,
			new_amount,
			delta_amount,
			delta_pct,
			currency,
			source,
			COALESCE(changed_by::text, ''),
			COALESCE(changed_by_name, ''),
			COALESCE(notes, ''),
			recorded_at
		FROM core.property_price_history
		WHERE tenant_id = $1 AND property_id = $2
		ORDER BY recorded_at DESC, id DESC
		LIMIT 500
	`, tenantID, propertyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*property.PriceHistoryEntry, 0)
	for rows.Next() {
		var (
			item    property.PriceHistoryEntry
			kindStr string
			prevAmt sql.NullFloat64
			dPct    sql.NullFloat64
		)
		if err := rows.Scan(
			&item.ID,
			&item.TenantID,
			&item.PropertyID,
			&kindStr,
			&prevAmt,
			&item.NewAmount,
			&item.DeltaAmount,
			&dPct,
			&item.Currency,
			&item.Source,
			&item.ChangedBy,
			&item.ChangedByName,
			&item.Notes,
			&item.RecordedAt,
		); err != nil {
			return nil, err
		}
		item.PriceKind = property.PriceKind(kindStr)
		if prevAmt.Valid {
			v := prevAmt.Float64
			item.PreviousAmount = &v
		}
		if dPct.Valid {
			v := dPct.Float64
			item.DeltaPct = &v
		}
		out = append(out, &item)
	}
	return out, rows.Err()
}

func (r *propertyHistoryPostgresRepository) resolveLeadName(ctx context.Context, tx *sqlx.Tx, tenantID, leadID string) string {
	var name sql.NullString
	const q = `
		SELECT COALESCE(metadata->>'name', '')
		FROM crm.leads
		WHERE id = $1::uuid AND tenant_id = $2::uuid
		LIMIT 1
	`
	if tx != nil {
		_ = tx.QueryRowContext(ctx, q, leadID, tenantID).Scan(&name)
	} else {
		_ = r.db.QueryRowContext(ctx, q, leadID, tenantID).Scan(&name)
	}
	return strings.TrimSpace(name.String)
}

func (r *propertyHistoryPostgresRepository) SyncOwners(
	ctx context.Context,
	tenantID, propertyID string,
	currentOwners []property.OwnerRef,
	openReason, closeReason, dealID, contractID string,
	at time.Time,
) error {
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(propertyID) == "" {
		return fmt.Errorf("tenant_id and property_id are required")
	}
	if at.IsZero() {
		at = time.Now().UTC()
	}
	if openReason == "" {
		openReason = "manual"
	}
	if closeReason == "" {
		closeReason = "removed"
	}

	return r.db.RunInTx(ctx, func(tx *sqlx.Tx) error {
		// Read currently open ownership rows for this property & tenant
		rows, err := tx.QueryContext(ctx, `
			SELECT id::text, lead_id::text, percentage
			FROM core.property_owner_history
			WHERE tenant_id = $1 AND property_id = $2 AND is_current = true
		`, tenantID, propertyID)
		if err != nil {
			return err
		}
		type activeRow struct {
			id         string
			leadID     string
			percentage sql.NullFloat64
		}
		activeByLead := make(map[string]activeRow)
		for rows.Next() {
			var ar activeRow
			if scanErr := rows.Scan(&ar.id, &ar.leadID, &ar.percentage); scanErr != nil {
				rows.Close()
				return scanErr
			}
			activeByLead[ar.leadID] = ar
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		desiredByLead := make(map[string]property.OwnerRef, len(currentOwners))
		for _, ow := range currentOwners {
			leadID := strings.TrimSpace(ow.ID)
			if leadID == "" {
				continue
			}
			desiredByLead[leadID] = ow
		}

		// Close owners that are no longer in the desired current list
		for leadID, active := range activeByLead {
			if _, keep := desiredByLead[leadID]; keep {
				continue
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE core.property_owner_history
				SET is_current = false,
				    ended_at = $1,
				    reason = CASE
				        WHEN reason IN ('initial', 'initial_capture', 'manual_update', 'captacao', 'create', 'manual', 'purchase')
				        THEN $2
				        ELSE reason
				    END,
				    deal_id = COALESCE(deal_id, $3),
				    contract_id = COALESCE(contract_id, $4)
				WHERE id = $5 AND tenant_id = $6
			`, at, closeReason, nullableUUIDString(dealID), nullableUUIDString(contractID), active.id, tenantID); err != nil {
				return err
			}
		}

		// Open new active rows (or update share percentage when unchanged person stays owner)
		for _, ow := range currentOwners {
			leadID := strings.TrimSpace(ow.ID)
			if leadID == "" {
				continue
			}
			if _, parseErr := uuid.Parse(leadID); parseErr != nil {
				continue
			}
			ownerType := strings.TrimSpace(ow.Type)
			if ownerType == "" {
				ownerType = "person"
			}
			var pctArg any
			if ow.Percentage > 0 {
				pctArg = ow.Percentage
			}
			if existing, exists := activeByLead[leadID]; exists {
				existingPct := 0.0
				if existing.percentage.Valid {
					existingPct = existing.percentage.Float64
				}
				if existingPct != ow.Percentage {
					if _, err := tx.ExecContext(ctx, `
						UPDATE core.property_owner_history
						SET percentage = $1,
						    owner_type = $2
						WHERE id = $3 AND tenant_id = $4
					`, pctArg, ownerType, existing.id, tenantID); err != nil {
						return err
					}
				}
				continue
			}

			startedAt := ow.Since
			if startedAt.IsZero() || startedAt.Year() < 1900 {
				startedAt = at
			}
			ownerName := r.resolveLeadName(ctx, tx, tenantID, leadID)
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO core.property_owner_history (
					id, tenant_id, property_id, lead_id, owner_name, owner_type, percentage,
					started_at, is_current, reason, deal_id, contract_id
				) VALUES (
					$1, $2, $3, $4, NULLIF($5, ''), $6, $7,
					$8, true, $9, $10, $11
				)
			`,
				uuid.NewString(),
				tenantID,
				propertyID,
				leadID,
				ownerName,
				ownerType,
				pctArg,
				startedAt,
				openReason,
				nullableUUIDString(dealID),
				nullableUUIDString(contractID),
			); err != nil {
				return err
			}
		}

		return nil
	})
}

func (r *propertyHistoryPostgresRepository) ListOwnerHistory(ctx context.Context, tenantID, propertyID string) ([]*property.OwnerHistoryEntry, error) {
	if strings.TrimSpace(tenantID) == "" || strings.TrimSpace(propertyID) == "" {
		return []*property.OwnerHistoryEntry{}, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT
			h.id::text,
			h.tenant_id::text,
			h.property_id::text,
			h.lead_id::text,
			COALESCE(NULLIF(h.owner_name, ''), NULLIF(l.metadata->>'name', ''), ''),
			h.owner_type,
			h.percentage,
			h.started_at,
			h.ended_at,
			h.is_current,
			h.reason,
			COALESCE(h.deal_id::text, ''),
			COALESCE(h.contract_id::text, ''),
			h.created_at
		FROM core.property_owner_history h
		LEFT JOIN crm.leads l ON l.id = h.lead_id AND l.tenant_id = h.tenant_id
		WHERE h.tenant_id = $1 AND h.property_id = $2
		ORDER BY h.is_current DESC, h.started_at DESC, h.created_at DESC
		LIMIT 200
	`, tenantID, propertyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*property.OwnerHistoryEntry, 0)
	for rows.Next() {
		var (
			item    property.OwnerHistoryEntry
			pct     sql.NullFloat64
			endedAt sql.NullTime
		)
		if err := rows.Scan(
			&item.ID,
			&item.TenantID,
			&item.PropertyID,
			&item.LeadID,
			&item.OwnerName,
			&item.OwnerType,
			&pct,
			&item.StartedAt,
			&endedAt,
			&item.IsCurrent,
			&item.Reason,
			&item.DealID,
			&item.ContractID,
			&item.CreatedAt,
		); err != nil {
			return nil, err
		}
		if pct.Valid {
			v := pct.Float64
			item.Percentage = &v
		}
		if endedAt.Valid {
			t := endedAt.Time
			item.EndedAt = &t
		}
		out = append(out, &item)
	}
	return out, rows.Err()
}
