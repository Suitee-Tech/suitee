package services

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-financial/internal/domain/rental"
)

func isRentalNotFoundErr(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, sql.ErrNoRows) || strings.Contains(strings.ToLower(err.Error()), "not found")
}

// NewGuaranteeLifecycleEventHandler keeps financial.rentals.metadata->'guarantee'
// aligned with deal.guarantee.{updated,activated,uncovered} events from toca-deal.
func NewGuaranteeLifecycleEventHandler(rentalRepo rental.Repository) events.EventHandler {
	return func(ctx context.Context, evt events.Event) error {
		if rentalRepo == nil || evt == nil {
			return nil
		}
		var payload contracts.GuaranteeEventPayload
		raw, err := json.Marshal(evt.Payload())
		if err != nil {
			return err
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			return err
		}
		if payload.TenantID == "" || (payload.ContractID == "" && payload.DealID == "") {
			return nil
		}
		var ren *rental.Rental
		if payload.ContractID != "" {
			ren, err = rentalRepo.GetByContractID(ctx, payload.TenantID, payload.ContractID)
			if err != nil && !isRentalNotFoundErr(err) {
				return err
			}
			if isRentalNotFoundErr(err) {
				ren = nil
				err = nil
			}
		}
		if ren == nil && payload.DealID != "" {
			ren, err = rentalRepo.GetByDealID(ctx, payload.TenantID, payload.DealID)
			if err != nil && !isRentalNotFoundErr(err) {
				return err
			}
			if isRentalNotFoundErr(err) {
				ren = nil
				err = nil
			}
		}
		if ren == nil {
			return nil
		}
		if ren.Guarantee == nil {
			ren.Guarantee = &rental.GuaranteeSummary{}
		}
		// Ignore stale out-of-order events across separate RabbitMQ queues.
		if payload.OccurredAt != "" && ren.Guarantee.LastEventAt != "" {
			incoming, incErr := time.Parse(time.RFC3339, payload.OccurredAt)
			current, curErr := time.Parse(time.RFC3339, ren.Guarantee.LastEventAt)
			if incErr == nil && curErr == nil && incoming.Before(current) {
				return nil
			}
		}
		if payload.OccurredAt != "" {
			ren.Guarantee.LastEventAt = payload.OccurredAt
		}
		if payload.GuaranteeID != "" {
			ren.Guarantee.ID = payload.GuaranteeID
		}
		if payload.Type != "" {
			ren.Guarantee.Type = payload.Type
		}
		if payload.LegalCategory != "" {
			ren.Guarantee.LegalCategory = payload.LegalCategory
		}
		if payload.Subtype != "" {
			ren.Guarantee.Subtype = payload.Subtype
		}
		if payload.PayoutMode != "" {
			ren.Guarantee.PayoutMode = payload.PayoutMode
		}
		if payload.ProviderCode != "" {
			ren.Guarantee.ProviderCode = payload.ProviderCode
		}
		if payload.PolicyOrRef != "" {
			ren.Guarantee.PolicyOrRef = payload.PolicyOrRef
		}
		if payload.ValidFrom != "" {
			ren.Guarantee.ValidFrom = payload.ValidFrom
		}
		if payload.ValidUntil != "" {
			ren.Guarantee.ValidUntil = payload.ValidUntil
		}
		switch evt.Name() {
		case "deal.guarantee.activated":
			ren.Guarantee.WorkflowStatus = "GARANTIA_ATIVA"
		case "deal.guarantee.uncovered":
			ren.Guarantee.WorkflowStatus = "GARANTIA_DESCOBERTA"
		default:
			if strings.TrimSpace(payload.Status) != "" {
				ren.Guarantee.WorkflowStatus = strings.TrimSpace(payload.Status)
			}
		}
		if err := rentalRepo.Update(ctx, ren); err != nil {
			log.Printf("[toca-financial] guarantee sync failed rental=%s event=%s: %v", ren.ID, evt.Name(), err)
			return err
		}
		return nil
	}
}
