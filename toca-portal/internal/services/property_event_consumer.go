package services

import (
	"context"
	"encoding/json"
	"log"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
)

// PropertyEventConsumer refreshes active portal feeds after a canonical
// property change. The event handler only schedules work and acknowledges the
// message; property writes in toca-core are never held up by portal/network
// availability.
type PropertyEventConsumer struct {
	integRepo   integration.Repository
	syncService *SyncService
}

func NewPropertyEventConsumer(integRepo integration.Repository, syncService *SyncService) *PropertyEventConsumer {
	return &PropertyEventConsumer{integRepo: integRepo, syncService: syncService}
}

func (c *PropertyEventConsumer) Subscribe(bus events.EventBus) error {
	if bus == nil {
		return nil
	}
	return bus.SubscribeWithQueue("toca-portal-property-updates", "property.updated", c.handle)
}

func (c *PropertyEventConsumer) handle(ctx context.Context, event events.Event) error {
	if c == nil || c.integRepo == nil || c.syncService == nil || event == nil {
		return nil
	}
	payload, ok := event.Payload().(contracts.PropertyUpdatedEventPayload)
	if !ok {
		// RabbitMQ decoders may expose a map instead of the concrete contract.
		raw, err := json.Marshal(event.Payload())
		if err != nil {
			return err
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			return err
		}
	}
	if payload.TenantID == "" {
		return nil
	}
	ctx = appCtx.WithTenantID(ctx, payload.TenantID)

	integrations, err := c.integRepo.ListByTenant(ctx, payload.TenantID)
	if err != nil {
		return err
	}
	for _, integ := range integrations {
		if integ == nil || integ.Status != integration.IntegrationActive {
			continue
		}
		go func(integ *integration.PortalIntegration) {
			syncCtx, cancel := context.WithTimeout(appCtx.WithTenantID(context.Background(), integ.TenantID), 5*time.Minute)
			defer cancel()
			if _, err := c.syncService.TriggerSync(syncCtx, integ.TenantID, integ.ID); err != nil {
				log.Printf("[PropertyEventConsumer] feed refresh failed for integration %s/property %s: %v", integ.ID, payload.PropertyID, err)
			}
		}(integ)
	}
	return nil
}
