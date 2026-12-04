package services

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/property"
	repository "github.com/oginoino/toca-core/internal/repositories"
	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

func NewDealEventHandler(propService PropertyService) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		// Payload is expected to be map[string]interface{} from JSON unmarshal
		payload, ok := event.Payload().(map[string]interface{})
		if !ok {
			// Try to handle if it's already the struct (in memory bus)
			return fmt.Errorf("invalid payload type: %T", event.Payload())
		}

		// Extract fields safely
		propID, _ := payload["property_id"].(string)
		newStatus, _ := payload["new_status"].(string)
		dealType, _ := payload["deal_type"].(string)
		tenantID, _ := payload["tenant_id"].(string)

		if propID == "" || newStatus == "" {
			return nil // Skip invalid events
		}
		if strings.TrimSpace(tenantID) != "" {
			ctx = appCtx.WithTenantID(ctx, tenantID)
		}

		var propStatus property.PropertyStatus
		switch newStatus {
		case "NEGOTIATION":
			propStatus = property.PropertyStatusNegotiating
		case "PROPOSAL":
			propStatus = property.PropertyStatusProposal
		case "ANALYSIS":
			propStatus = property.PropertyStatusAnalysis
		case "CONTRACT":
			propStatus = property.PropertyStatusContract
		case "CONVERTED":
			if dealType == "RENT" || dealType == "rent" || dealType == "LOCACAO" || dealType == "locacao" {
				propStatus = property.PropertyStatusRented
			} else {
				propStatus = property.PropertyStatusSold
			}
		case "CANCELLED":
			// If cancelled, it goes back to... Published? Attending?
			// Ideally it should go back to the previous state, but we don't track it easily here.
			// Let's assume Published to be safe and visible again.
			propStatus = property.PropertyStatusPublished
		default:
			// No change for other statuses yet
			return nil
		}

		// Log the action
		fmt.Printf("Updating property %s status to %s based on deal status %s\n", propID, propStatus, newStatus)

		return propService.UpdateStatus(ctx, propID, propStatus)
	}
}

// NewContractSignedPropertyHandler reacts to signed sale contracts so property
// ownership and owner history transition from seller(s) to buyer(s) automatically.
func NewContractSignedPropertyHandler(propService PropertyService, crossRepo repository.CrossTenantRepository) events.EventHandler {
	return func(ctx context.Context, event events.Event) error {
		signed, ok := decodeContractSignedPayload(event.Payload())
		if !ok || strings.TrimSpace(signed.PropertyID) == "" || strings.TrimSpace(signed.TenantID) == "" {
			return nil
		}
		if !strings.EqualFold(signed.Type, "venda") && !strings.EqualFold(signed.Type, "sale") {
			return nil
		}

		ctx = appCtx.WithTenantID(ctx, signed.TenantID)

		signedAt := time.Now().UTC()
		if signed.SignedAt != "" {
			if parsed, err := time.Parse(time.RFC3339, signed.SignedAt); err == nil {
				signedAt = parsed
			}
		}

		buyerRefs := make([]property.OwnerRef, 0)
		seenLeads := make(map[string]struct{})
		for _, party := range signed.Parties {
			if !strings.EqualFold(party.Role, "buyer") {
				continue
			}
			leadID := strings.TrimSpace(party.LeadID)
			if leadID == "" {
				continue
			}
			if _, dup := seenLeads[leadID]; dup {
				continue
			}
			if crossRepo != nil {
				exists, err := crossRepo.LeadExists(ctx, signed.TenantID, leadID)
				if err != nil {
					return fmt.Errorf("validate buyer lead %s: %w", leadID, err)
				}
				if !exists {
					continue
				}
			}
			seenLeads[leadID] = struct{}{}
			buyerRefs = append(buyerRefs, property.OwnerRef{
				ID:         leadID,
				Type:       "person",
				Percentage: party.SharePct,
				Since:      signedAt,
			})
		}
		if len(buyerRefs) == 0 && strings.TrimSpace(signed.CustomerID) != "" {
			leadID := strings.TrimSpace(signed.CustomerID)
			valid := true
			if crossRepo != nil {
				exists, err := crossRepo.LeadExists(ctx, signed.TenantID, leadID)
				if err != nil {
					return fmt.Errorf("validate fallback buyer lead %s: %w", leadID, err)
				}
				valid = exists
			}
			if valid {
				buyerRefs = append(buyerRefs, property.OwnerRef{
					ID:         leadID,
					Type:       "person",
					Percentage: 100,
					Since:      signedAt,
				})
			}
		}
		if len(buyerRefs) == 0 {
			return nil
		}
		if len(buyerRefs) == 1 && buyerRefs[0].Percentage <= 0 {
			buyerRefs[0].Percentage = 100
		}

		return propService.TransferOwnershipFromDeal(
			ctx,
			signed.TenantID,
			signed.PropertyID,
			buyerRefs,
			signed.DealID,
			signed.ContractID,
			signedAt,
		)
	}
}

func decodeContractSignedPayload(raw interface{}) (contracts.ContractSignedEventPayload, bool) {
	switch p := raw.(type) {
	case contracts.ContractSignedEventPayload:
		return p, true
	case *contracts.ContractSignedEventPayload:
		if p == nil {
			return contracts.ContractSignedEventPayload{}, false
		}
		return *p, true
	case map[string]interface{}:
		out := contracts.ContractSignedEventPayload{}
		out.DealID, _ = p["deal_id"].(string)
		out.ContractID, _ = p["contract_id"].(string)
		out.TenantID, _ = p["tenant_id"].(string)
		out.SignedAt, _ = p["signed_at"].(string)
		out.Type, _ = p["type"].(string)
		out.CustomerID, _ = p["customer_id"].(string)
		out.OwnerID, _ = p["owner_id"].(string)
		out.PropertyID, _ = p["property_id"].(string)
		if partiesRaw, ok := p["parties"].([]interface{}); ok {
			for _, item := range partiesRaw {
				m, ok := item.(map[string]interface{})
				if !ok {
					continue
				}
				var pp contracts.PartyPayload
				pp.PartyID, _ = m["party_id"].(string)
				pp.LeadID, _ = m["lead_id"].(string)
				pp.Role, _ = m["role"].(string)
				pp.IsPrimary, _ = m["is_primary"].(bool)
				if sp, ok := m["share_pct"].(float64); ok {
					pp.SharePct = sp
				}
				out.Parties = append(out.Parties, pp)
			}
		}
		return out, true
	default:
		return contracts.ContractSignedEventPayload{}, false
	}
}
