package services

import (
	"context"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// NewMaintenanceRequestedEventHandler reacts to maintenance.requested events
// from toca-ops by creating a Charge tied to either the tenant lead or the
// owner lead — depending on payload.payer_role.
//
// Behaviour matrix:
//
//	payer_role="tenant"  → charge against the tenant lead (incluído no boleto do mês seguinte)
//	payer_role="owner"   → charge against the owner lead (descontado no próximo repasse)
//	payer_role="shared"  → currently treated as tenant; tenant policy can refine
//	payer_role=""        → no charge created; we just log and ack the event
//
// Skipping the charge when `payer_role` is empty keeps existing customers
// (who haven't configured policies yet) running without surprise billing.
// Idempotency: source_event_id is derived from the ticket_id so broker
// redeliveries collapse via the partial unique index in supabase (migration
// 20260518120000_charges_source_event_id_idx.sql).
func NewMaintenanceRequestedEventHandler(chargeService *ChargeService, transferServices ...*TransferService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeMaintenancePayload(event)
		if err != nil {
			return err
		}

		if payload.PayerRole == "" || payload.EstimatedCost <= 0 {
			// No policy → we simply ack. The notification handler in
			// toca-comm still fires (it doesn't need PayerRole).
			return nil
		}

		var (
			leadID  string
			ownerID = payload.RequesterLeadID // owner-lead is the typical fallback
			desc    = "Manutenção: " + payload.Category
		)
		switch payload.PayerRole {
		case "tenant":
			leadID = payload.RequesterLeadID
		case "owner", "shared":
			if len(transferServices) == 0 || transferServices[0] == nil {
				return fmt.Errorf("owner maintenance deduction requires transfer service")
			}
			ref := time.Now().Format("2006-01")
			return transferServices[0].ApplyDeduction(
				ctx, payload.TenantID, payload.ContractID, ref, "MAINTENANCE",
				fmt.Sprintf("Manutenção: %s (#%s)", payload.Category, payload.TicketID),
				payload.TicketID, payload.EstimatedCost,
			)
		case "agency":
			// Responsabilidade própria da imobiliária: não cobrar inquilino
			// nem descontar do proprietário.
			return nil
		default:
			// Unknown role — be conservative, ack and skip.
			return nil
		}

		ref := time.Now().Format("2006-01")
		due := time.Now().AddDate(0, 0, 30) // give 30 days for maintenance settlement
		sourceEventID := events.DeriveNotificationID(payload.TicketID, "maintenance.requested")

		_, err = chargeService.CreateWithSourceEventID(
			ctx,
			sourceEventID,
			payload.ContractID,
			"", // dealID unknown at the maintenance layer
			leadID,
			leadID,
			ownerID,
			payload.PropertyID,
			payload.TenantID,
			charge.TypeMaintenance,
			fmt.Sprintf("%s (#%s)", desc, payload.TicketID),
			ref,
			payload.EstimatedCost,
			due,
		)
		if err != nil {
			return fmt.Errorf("maintenance charge for ticket %s: %w", payload.TicketID, err)
		}
		return nil
	}
}

// decodeMaintenancePayload extracts MaintenanceRequestedEventPayload from a
// raw events.Event without depending on JSON re-marshalling. Falls back to
// a permissive map decode so older publishers (that haven't migrated to
// the typed contract) still flow through.
func decodeMaintenancePayload(event events.Event) (contracts.MaintenanceRequestedEventPayload, error) {
	switch raw := event.Payload().(type) {
	case contracts.MaintenanceRequestedEventPayload:
		return raw, nil
	case contracts.MaintenanceRequestedEvent:
		return raw.Data, nil
	case map[string]interface{}:
		return contracts.MaintenanceRequestedEventPayload{
			TicketID:        getStr(raw, "ticket_id"),
			TenantID:        getStr(raw, "tenant_id"),
			PropertyID:      getStr(raw, "property_id"),
			ContractID:      getStr(raw, "contract_id"),
			RentalID:        getStr(raw, "rental_id"),
			RequesterLeadID: getStr(raw, "requester_lead_id"),
			Category:        getStr(raw, "category"),
			Priority:        getStr(raw, "priority"),
			Description:     getStr(raw, "description"),
			EstimatedCost:   getFloat(raw, "estimated_cost"),
			PayerRole:       getStr(raw, "payer_role"),
			Timestamp:       getStr(raw, "timestamp"),
		}, nil
	default:
		return contracts.MaintenanceRequestedEventPayload{}, fmt.Errorf("unsupported payload type %T", raw)
	}
}

func getStr(m map[string]interface{}, key string) string {
	if v, ok := m[key].(string); ok {
		return v
	}
	return ""
}

func getFloat(m map[string]interface{}, key string) float64 {
	if v, ok := m[key].(float64); ok {
		return v
	}
	return 0
}
