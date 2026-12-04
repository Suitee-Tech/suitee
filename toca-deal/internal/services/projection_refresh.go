package services

import (
	"context"
	"fmt"
	"log"
	"strconv"
	"strings"

	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

type propertyDealFinder interface {
	FindByPropertyID(ctx context.Context, propertyID string) ([]*deal.Deal, error)
}

// NewPropertyUpdatedHandler returns the bus handler that consumes
// property.updated and refreshes Contract.PropertyTitle on every contract
// that references the updated property.
//
// Closes the loop on audit P1.8: toca-core now emits property.updated when
// a property is renamed/edited; this consumer keeps the toca-deal snapshot
// in sync without forcing the UI to do a fresh lookup. Idempotent — a
// no-op title diff results in no DB write.
func NewPropertyUpdatedHandler(contractRepo contract.Repository) events.EventHandler {
	return NewPropertyUpdatedProjectionHandler(contractRepo, nil)
}

// NewPropertyUpdatedProjectionHandler consumes property.updated to refresh
// Contract.PropertyTitle on existing contracts AND sync open un-negotiated
// deals (LEAD / NEGOTIATION without proposals or contracts) with updated
// sale/rent catalog prices. Signed contracts and active negotiations with
// proposals are never overwritten.
func NewPropertyUpdatedProjectionHandler(contractRepo contract.Repository, dealRepo deal.Repository) events.EventHandler {
	return func(ctx context.Context, evt events.Event) error {
		propertyID, tenantID, newTitle, listingType, expectedValue, salePrice, rentPrice, ok := parsePropertyUpdatedPayload(evt.Payload())
		if !ok {
			log.Printf("property.updated: unexpected payload type %T", evt.Payload())
			return nil
		}
		if propertyID == "" {
			return nil
		}

		contractsByDealID := make(map[string]bool)
		if contractRepo != nil {
			contractsList, err := contractRepo.ListByPropertyID(ctx, propertyID)
			if err != nil {
				return fmt.Errorf("list contracts by property %s: %w", propertyID, err)
			}
			for _, c := range contractsList {
				if c == nil {
					continue
				}
				if c.DealID != "" {
					contractsByDealID[c.DealID] = true
				}
				if c.PropertyTitle == newTitle {
					continue
				}
				updateCtx := pkgctx.WithTenantID(ctx, c.TenantID)
				if tenantID != "" && c.TenantID != tenantID {
					log.Printf("property.updated: contract %s tenant=%s diverges from event tenant=%s; skipping", c.ID, c.TenantID, tenantID)
					continue
				}
				c.PropertyTitle = newTitle
				if err := contractRepo.Update(updateCtx, c); err != nil {
					return fmt.Errorf("update contract %s with refreshed title: %w", c.ID, err)
				}
			}
		}

		finder, canFindDeals := dealRepo.(propertyDealFinder)
		if !canFindDeals || dealRepo == nil {
			return nil
		}
		deals, err := finder.FindByPropertyID(ctx, propertyID)
		if err != nil {
			return fmt.Errorf("find deals by property %s: %w", propertyID, err)
		}
		for _, d := range deals {
			if d == nil {
				continue
			}
			if tenantID != "" && d.TenantID != tenantID {
				log.Printf("property.updated: deal %s tenant=%s diverges from event tenant=%s; skipping", d.ID, d.TenantID, tenantID)
				continue
			}
			if d.Status != deal.StatusNegotiation {
				continue
			}
			if len(d.Proposals) > 0 || contractsByDealID[d.ID] {
				continue
			}
			targetValue := resolveDealCatalogValue(d.Type, listingType, expectedValue, salePrice, rentPrice)
			if targetValue <= 0 || d.Value == targetValue {
				continue
			}
			d.Value = targetValue
			updateCtx := pkgctx.WithTenantID(ctx, d.TenantID)
			if err := dealRepo.Update(updateCtx, d); err != nil {
				return fmt.Errorf("update deal %s with refreshed property value: %w", d.ID, err)
			}
		}
		return nil
	}
}

func resolveDealCatalogValue(dealType deal.Type, listingType string, expectedValue, salePrice, rentPrice float64) float64 {
	if dealType == deal.TypeRent {
		if rentPrice > 0 {
			return rentPrice
		}
		if strings.EqualFold(listingType, "rent") && expectedValue > 0 {
			return expectedValue
		}
		return 0
	}
	if dealType == deal.TypeSale {
		if salePrice > 0 {
			return salePrice
		}
		if strings.EqualFold(listingType, "sale") && expectedValue > 0 {
			return expectedValue
		}
		return 0
	}
	return 0
}

func parsePropertyUpdatedPayload(raw interface{}) (propertyID, tenantID, title, listingType string, expectedValue, salePrice, rentPrice float64, ok bool) {
	switch p := raw.(type) {
	case contracts.PropertyUpdatedEventPayload:
		return p.PropertyID, p.TenantID, p.PropertyTitle, p.ListingType, p.ExpectedValue, p.SalePrice, p.RentPrice, true
	case *contracts.PropertyUpdatedEventPayload:
		if p == nil {
			return "", "", "", "", 0, 0, 0, false
		}
		return p.PropertyID, p.TenantID, p.PropertyTitle, p.ListingType, p.ExpectedValue, p.SalePrice, p.RentPrice, true
	case map[string]interface{}:
		return stringField(p, "property_id"),
			stringField(p, "tenant_id"),
			stringField(p, "property_title"),
			stringField(p, "listing_type"),
			floatField(p, "expected_value"),
			floatField(p, "sale_price"),
			floatField(p, "rent_price"),
			true
	default:
		return "", "", "", "", 0, 0, 0, false
	}
}

func floatField(m map[string]interface{}, key string) float64 {
	v, exists := m[key]
	if !exists || v == nil {
		return 0
	}
	switch n := v.(type) {
	case float64:
		return n
	case float32:
		return float64(n)
	case int:
		return float64(n)
	case int64:
		return float64(n)
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
		if err == nil {
			return parsed
		}
	}
	return 0
}

// NewLeadUpdatedHandler returns the bus handler that consumes lead.updated
// and refreshes Party.Name/Email/Phone snapshots in every Deal whose Party
// list references the updated Lead.
//
// Party labels are denormalized from Lead at deal creation; without this
// consumer, renaming a Lead in toca-crm leaves the deal showing stale
// data until the user manually re-saves. dealRepo.FindByPartyLeadID
// already exists for this exact purpose — we just wire it into the event.
func NewLeadUpdatedHandler(dealRepo deal.Repository) events.EventHandler {
	return func(ctx context.Context, evt events.Event) error {
		payload, ok := evt.Payload().(map[string]interface{})
		if !ok {
			log.Printf("lead.updated: unexpected payload type %T", evt.Payload())
			return nil
		}
		leadID := stringField(payload, "lead_id")
		tenantID := stringField(payload, "tenant_id")
		name := strings.TrimSpace(stringField(payload, "name"))
		email := strings.TrimSpace(stringField(payload, "email"))
		phone := strings.TrimSpace(stringField(payload, "phone"))
		docNum := strings.TrimSpace(stringField(payload, "document"))
		if leadID == "" {
			return nil
		}
		// At least one identifying field is required — if all are
		// empty the event is meaningless for label refresh, skip cleanly.
		if name == "" && email == "" && phone == "" && docNum == "" {
			return nil
		}

		deals, err := dealRepo.FindByPartyLeadID(ctx, leadID)
		if err != nil {
			return fmt.Errorf("find deals by party lead %s: %w", leadID, err)
		}
		for _, d := range deals {
			if d == nil {
				continue
			}
			if tenantID != "" && d.TenantID != tenantID {
				log.Printf("lead.updated: deal %s tenant=%s diverges from event tenant=%s; skipping", d.ID, d.TenantID, tenantID)
				continue
			}
			changed := false
			for i := range d.Parties {
				if d.Parties[i].LeadID != leadID {
					continue
				}
				if name != "" && d.Parties[i].Name != name {
					d.Parties[i].Name = name
					changed = true
				}
				if email != "" && !strings.EqualFold(d.Parties[i].Email, email) {
					d.Parties[i].Email = email
					changed = true
				}
				if phone != "" && d.Parties[i].Phone != phone {
					d.Parties[i].Phone = phone
					changed = true
				}
				if docNum != "" && d.Parties[i].Document != docNum {
					d.Parties[i].Document = docNum
					digits := countDigits(docNum)
					if digits == 14 {
						d.Parties[i].Kind = deal.PartyKindCompany
					} else if digits == 11 && d.Parties[i].Kind == "" {
						d.Parties[i].Kind = deal.PartyKindPerson
					}
					changed = true
				}
			}
			if !changed {
				continue
			}
			updateCtx := pkgctx.WithTenantID(ctx, d.TenantID)
			if err := dealRepo.Update(updateCtx, d); err != nil {
				return fmt.Errorf("update deal %s with refreshed party labels: %w", d.ID, err)
			}
		}
		return nil
	}
}

func countDigits(s string) int {
	n := 0
	for _, r := range s {
		if r >= '0' && r <= '9' {
			n++
		}
	}
	return n
}
