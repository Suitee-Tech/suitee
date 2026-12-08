package services

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"sync"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
)

const (
	defaultPropertyRefreshDebounce    = 2 * time.Second
	defaultPropertyRefreshConcurrency = 4
)

type integrationRefreshState struct {
	tenantID string
	integID  string
	timer    *time.Timer
	running  bool
	dirty    bool
}

// PropertyEventConsumer refreshes active portal feeds after a canonical
// property change. Burst edits for the same integration are debounced and
// coalesced through a bounded worker semaphore so property updates never trigger
// unbounded full-tenant feed regenerations.
type PropertyEventConsumer struct {
	integRepo   integration.Repository
	syncService *SyncService
	debounce    time.Duration
	sem         chan struct{}

	mu     sync.Mutex
	closed bool
	states map[string]*integrationRefreshState
	wg     sync.WaitGroup
}

func NewPropertyEventConsumer(integRepo integration.Repository, syncService *SyncService) *PropertyEventConsumer {
	return &PropertyEventConsumer{
		integRepo:   integRepo,
		syncService: syncService,
		debounce:    defaultPropertyRefreshDebounce,
		sem:         make(chan struct{}, defaultPropertyRefreshConcurrency),
		states:      make(map[string]*integrationRefreshState),
	}
}

// WithDebounce configures the coalescing window before a queued feed refresh runs.
func (c *PropertyEventConsumer) WithDebounce(d time.Duration) *PropertyEventConsumer {
	if d > 0 {
		c.debounce = d
	}
	return c
}

// Close cancels pending debounce timers and waits for in-flight refreshes.
func (c *PropertyEventConsumer) Close() {
	c.mu.Lock()
	c.closed = true
	for id, st := range c.states {
		if st.timer != nil {
			st.timer.Stop()
			st.timer = nil
		}
		if !st.running {
			delete(c.states, id)
		}
	}
	c.mu.Unlock()
	c.wg.Wait()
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
		c.scheduleRefresh(integ.TenantID, integ.ID)
	}
	return nil
}

func (c *PropertyEventConsumer) scheduleRefresh(tenantID, integID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return
	}
	if c.states == nil {
		c.states = make(map[string]*integrationRefreshState)
	}
	st, ok := c.states[integID]
	if !ok {
		st = &integrationRefreshState{tenantID: tenantID, integID: integID}
		c.states[integID] = st
	} else {
		st.tenantID = tenantID
	}
	if st.running {
		st.dirty = true
		return
	}
	if st.timer != nil {
		// Already scheduled inside the debounce window; coalesce burst events.
		return
	}
	delay := c.debounce
	if delay <= 0 {
		delay = defaultPropertyRefreshDebounce
	}
	st.timer = time.AfterFunc(delay, func() {
		c.runCoalesced(integID)
	})
}

func (c *PropertyEventConsumer) runCoalesced(integID string) {
	c.mu.Lock()
	if c.closed {
		delete(c.states, integID)
		c.mu.Unlock()
		return
	}
	st, ok := c.states[integID]
	if !ok || st.running {
		c.mu.Unlock()
		return
	}
	st.timer = nil
	st.running = true
	st.dirty = false
	tenantID := st.tenantID
	c.wg.Add(1)
	c.mu.Unlock()

	defer c.wg.Done()

	if c.sem != nil {
		c.sem <- struct{}{}
		defer func() { <-c.sem }()
	}

	for {
		syncCtx, cancel := context.WithTimeout(appCtx.WithTenantID(context.Background(), tenantID), 5*time.Minute)
		_, err := c.syncService.TriggerSync(syncCtx, tenantID, integID)
		cancel()
		if err != nil && !errors.Is(err, ErrSyncInProgress) {
			log.Printf("[PropertyEventConsumer] feed refresh failed for integration %s: %v", integID, err)
		}

		c.mu.Lock()
		st, ok := c.states[integID]
		if !ok {
			c.mu.Unlock()
			return
		}
		if c.closed || !st.dirty {
			st.running = false
			st.dirty = false
			if st.timer == nil {
				delete(c.states, integID)
			}
			c.mu.Unlock()
			return
		}
		st.dirty = false
		tenantID = st.tenantID
		c.mu.Unlock()
	}
}
