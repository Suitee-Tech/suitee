package services

import (
	"context"
	"fmt"

	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

// NewCollectionEscalatedHandler keeps the contract aggregate clean while
// still surfacing inadimplência transitions to operators via the audit log.
// Per the FASE 4 decision (see plan), we do NOT mutate Contract.Status when
// a collection escalates — the live status is owned by toca-financial and
// the contract UI queries it via the security-deposit-balance + collection
// endpoints on demand.
func NewCollectionEscalatedHandler() events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeCollectionEscalatedPayload(event)
		if err != nil {
			return err
		}
		if payload.ContractID == "" || payload.TenantID == "" {
			return nil
		}
		audit.Record(ctx, audit.Entry{
			Action:     "collection.escalated",
			EntityType: "Contract",
			EntityID:   payload.ContractID,
			After: map[string]any{
				"collection_id":   payload.CollectionID,
				"previous_status": payload.PreviousStatus,
				"new_status":      payload.NewStatus,
				"total_debt":      payload.TotalDebt,
				"escalated_by":    payload.EscalatedBy,
			},
			Metadata: map[string]any{"path": "CollectionEscalatedHandler"},
		})
		return nil
	}
}

func decodeCollectionEscalatedPayload(event events.Event) (contracts.CollectionEscalatedEventPayload, error) {
	switch raw := event.Payload().(type) {
	case contracts.CollectionEscalatedEventPayload:
		return raw, nil
	case contracts.CollectionEscalatedEvent:
		return raw.Data, nil
	case map[string]interface{}:
		out := contracts.CollectionEscalatedEventPayload{
			CollectionID:   dealGetStr(raw, "collection_id"),
			ContractID:     dealGetStr(raw, "contract_id"),
			TenantID:       dealGetStr(raw, "tenant_id"),
			DebtorID:       dealGetStr(raw, "debtor_id"),
			PreviousStatus: dealGetStr(raw, "previous_status"),
			NewStatus:      dealGetStr(raw, "new_status"),
			EscalatedBy:    dealGetStr(raw, "escalated_by"),
			Timestamp:      dealGetStr(raw, "timestamp"),
		}
		if v, ok := raw["total_debt"].(float64); ok {
			out.TotalDebt = v
		}
		return out, nil
	default:
		return contracts.CollectionEscalatedEventPayload{}, fmt.Errorf("unsupported payload type %T", raw)
	}
}
