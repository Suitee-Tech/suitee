package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
)

func NewContractSignedInspectionHandler(inspectionService *InspectionService, keyServices ...*KeyService) events.EventHandler {
	var keyService *KeyService
	for _, ks := range keyServices {
		if ks != nil {
			keyService = ks
			break
		}
	}
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeContractSignedPayload(event)
		if err != nil {
			return err
		}
		if payload.ContractID == "" || payload.TenantID == "" || payload.PropertyID == "" {
			return fmt.Errorf("invalid contract.signed payload: missing contract/tenant/property")
		}
		if strings.TrimSpace(payload.AmendsContractID) != "" {
			log.Printf("[AUDIT] contract.signed: skipping ENTRY inspection for amendment contract=%s amends=%s", payload.ContractID, payload.AmendsContractID)
			return nil
		}
		if payload.Type != "" && payload.Type != "locacao" {
			return nil
		}

		scheduled, err := parseScheduledDate(payload.StartDate)
		if err != nil {
			log.Printf("contract.signed inspection: unparseable start_date=%q for contract=%s, defaulting to tomorrow", payload.StartDate, payload.ContractID)
			scheduled = time.Now().Add(24 * time.Hour)
		}

		id := events.DeriveNotificationID(payload.ContractID, "inspection.entry")
		guaranteeStatus := ""
		guaranteeType := ""
		if payload.Guarantee != nil && payload.Guarantee.Type != "SEM_GARANTIA" {
			guaranteeType = payload.Guarantee.Type
			if payload.Guarantee.WorkflowStatus == "GARANTIA_ATIVA" {
				guaranteeStatus = "GARANTIA_ATIVA"
			} else {
				guaranteeStatus = "PENDING_PAYMENT"
			}
		}
		insp := &inspection.Inspection{
			TenantID:             payload.TenantID,
			PropertyID:           payload.PropertyID,
			ContractID:           payload.ContractID,
			Type:                 inspection.TypeEntry,
			ScheduledDate:        scheduled,
			Status:               inspection.StatusAgendada,
			Findings:             []inspection.Finding{},
			GuaranteeStatus:      guaranteeStatus,
			GuaranteeType:        guaranteeType,
			LastGuaranteeEventAt: payload.SignedAt,
		}
		if err := inspectionService.CreateScheduled(ctx, id, insp); err != nil {
			return fmt.Errorf("create ENTRY inspection for contract %s: %w", payload.ContractID, err)
		}
		if keyService != nil && guaranteeStatus != "" {
			if err := keyService.LinkContractOnSigned(ctx, payload.TenantID, payload.PropertyID, payload.ContractID, guaranteeStatus, payload.SignedAt); err != nil {
				return fmt.Errorf("sync ops.keys guarantee status for contract %s: %w", payload.ContractID, err)
			}
		}
		log.Printf("[AUDIT] contract.signed: scheduled ENTRY inspection id=%s for contract=%s on %s", id, payload.ContractID, scheduled.Format("2006-01-02"))
		return nil
	}
}

func decodeContractSignedPayload(event events.Event) (contracts.ContractSignedEventPayload, error) {
	switch raw := event.Payload().(type) {
	case contracts.ContractSignedEventPayload:
		return raw, nil
	case contracts.ContractSignedEvent:
		return raw.Data, nil
	case map[string]interface{}:
		out := contracts.ContractSignedEventPayload{
			DealID:           getStr(raw, "deal_id"),
			ContractID:       getStr(raw, "contract_id"),
			AmendsContractID: getStr(raw, "amends_contract_id"),
			TenantID:         getStr(raw, "tenant_id"),
			SignedAt:         getStr(raw, "signed_at"),
			StartDate:        getStr(raw, "start_date"),
			EndDate:          getStr(raw, "end_date"),
			Type:             getStr(raw, "type"),
			CustomerID:       getStr(raw, "customer_id"),
			OwnerID:          getStr(raw, "owner_id"),
			PropertyID:       getStr(raw, "property_id"),
		}
		if gMap, ok := raw["guarantee"].(map[string]interface{}); ok {
			out.Guarantee = &contracts.ContractGuaranteePayload{
				Type:           getStr(gMap, "type"),
				WorkflowStatus: getStr(gMap, "workflow_status"),
			}
		}
		return out, nil
	default:
		return contracts.ContractSignedEventPayload{}, fmt.Errorf("unsupported payload type %T", raw)
	}
}

func getStr(m map[string]interface{}, key string) string {
	if v, ok := m[key].(string); ok {
		return v
	}
	return ""
}

func parseScheduledDate(s string) (time.Time, error) {
	if s == "" {
		return time.Time{}, fmt.Errorf("empty date")
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t, nil
	}
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return t, nil
	}
	return time.Time{}, fmt.Errorf("unparseable date %q", s)
}

// NewGuaranteeLifecycleHandler syncs deal.guarantee.{activated,uncovered,updated}
// into ENTRY inspections and linked ops.keys (unlocking/locking key handover).
func NewGuaranteeLifecycleHandler(inspectionService *InspectionService, keyServices ...*KeyService) events.EventHandler {
	var keyService *KeyService
	for _, ks := range keyServices {
		if ks != nil {
			keyService = ks
			break
		}
	}
	return func(ctx context.Context, event events.Event) error {
		payload, err := decodeGuaranteeEventPayload(event)
		if err != nil {
			return err
		}
		if payload.TenantID == "" || payload.ContractID == "" {
			return nil
		}
		target := payload.Status
		switch event.Name() {
		case "deal.guarantee.activated":
			target = "GARANTIA_ATIVA"
		case "deal.guarantee.uncovered":
			target = "GARANTIA_DESCOBERTA"
		}
		if target == "" {
			return nil
		}
		if err := inspectionService.UpdateGuaranteeStatusAt(ctx, payload.TenantID, payload.ContractID, target, payload.Type, payload.OccurredAt); err != nil {
			return fmt.Errorf("update ENTRY inspection guarantee_status for contract %s: %w", payload.ContractID, err)
		}
		if keyService != nil {
			if err := keyService.UpdateGuaranteeStatusAt(ctx, payload.TenantID, payload.ContractID, target, payload.OccurredAt); err != nil {
				return fmt.Errorf("update ops.keys guarantee_status for contract %s: %w", payload.ContractID, err)
			}
		}
		log.Printf("[AUDIT] %s: updated ENTRY inspection and keys guarantee_status=%s contract=%s", event.Name(), target, payload.ContractID)
		return nil
	}
}

func decodeGuaranteeEventPayload(event events.Event) (contracts.GuaranteeEventPayload, error) {
	switch raw := event.Payload().(type) {
	case contracts.GuaranteeEventPayload:
		return raw, nil
	case contracts.GuaranteeActivatedEvent:
		return raw.Data, nil
	case contracts.GuaranteeUncoveredEvent:
		return raw.Data, nil
	case contracts.GuaranteeUpdatedEvent:
		return raw.Data, nil
	case map[string]interface{}:
		return contracts.GuaranteeEventPayload{
			GuaranteeID: getStr(raw, "guarantee_id"),
			DealID:      getStr(raw, "deal_id"),
			ContractID:  getStr(raw, "contract_id"),
			TenantID:    getStr(raw, "tenant_id"),
			Type:        getStr(raw, "type"),
			Status:      getStr(raw, "status"),
			OccurredAt:  getStr(raw, "occurred_at"),
		}, nil
	default:
		return contracts.GuaranteeEventPayload{}, fmt.Errorf("unsupported guarantee payload type %T", raw)
	}
}
