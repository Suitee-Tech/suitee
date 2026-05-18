package service_test

import (
	"context"
	"sync"
	"testing"

	pkgevents "github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/domain/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/service"
	"github.com/stretchr/testify/assert"
)

// inMemoryMaintenanceRepo is a minimal Repository stub. Only the methods
// exercised by the service tests are implemented; everything else returns
// zero values so the interface is still satisfied.
type inMemoryMaintenanceRepo struct {
	mu      sync.Mutex
	tickets map[string]*maintenance.MaintenanceTicket
}

func newInMemoryMaintenanceRepo() *inMemoryMaintenanceRepo {
	return &inMemoryMaintenanceRepo{tickets: make(map[string]*maintenance.MaintenanceTicket)}
}

func (r *inMemoryMaintenanceRepo) Create(ctx context.Context, t *maintenance.MaintenanceTicket) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *t
	r.tickets[t.ID] = &cp
	return nil
}

func (r *inMemoryMaintenanceRepo) GetByID(ctx context.Context, id string) (*maintenance.MaintenanceTicket, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t, ok := r.tickets[id]
	if !ok {
		return nil, nil
	}
	// Return a copy so callers that mutate the result (e.g. service.Update)
	// don't accidentally corrupt the in-memory state. Mirrors what a real
	// Mongo/Postgres repo does — the unmarshalled doc is always a fresh copy.
	cp := *t
	return &cp, nil
}

func (r *inMemoryMaintenanceRepo) Update(ctx context.Context, t *maintenance.MaintenanceTicket) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *t
	r.tickets[t.ID] = &cp
	return nil
}

func (r *inMemoryMaintenanceRepo) Delete(ctx context.Context, id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.tickets, id)
	return nil
}

func (r *inMemoryMaintenanceRepo) List(ctx context.Context, tenantID, status string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return nil, 0, nil
}

func (r *inMemoryMaintenanceRepo) ListByProperty(ctx context.Context, tenantID, propertyID string, limit, offset int64) ([]*maintenance.MaintenanceTicket, int64, error) {
	return nil, 0, nil
}

// captureEventBus collects every published event for inspection. Uses
// PublishReliable directly — the handler doesn't subscribe in these tests.
type captureEventBus struct {
	mu     sync.Mutex
	events []pkgevents.Event
}

func (b *captureEventBus) Publish(ctx context.Context, e pkgevents.Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.events = append(b.events, e)
	return nil
}

func (b *captureEventBus) PublishReliable(ctx context.Context, e pkgevents.Event) error {
	return b.Publish(ctx, e)
}

func (b *captureEventBus) Subscribe(name string, h pkgevents.EventHandler) error { return nil }

func (b *captureEventBus) SubscribeWithQueue(queue, name string, h pkgevents.EventHandler) error {
	return nil
}

func (b *captureEventBus) byName(name string) []pkgevents.Event {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := make([]pkgevents.Event, 0)
	for _, e := range b.events {
		if e.Name() == name {
			out = append(out, e)
		}
	}
	return out
}

func TestMaintenanceService_Create_PublishesRequestedEventWithPayerRole(t *testing.T) {
	repo := newInMemoryMaintenanceRepo()
	bus := &captureEventBus{}
	svc := service.NewMaintenanceService(repo, bus)

	ticket := maintenance.New(
		"hidraulica", "Reparo", "prop-1", "contract-1",
		"Casa do Joao", "Joao Inquilino", "tenant", "alta",
		"Vazamento no banheiro", "tenant-1",
	)
	ticket.RequesterLeadID = "lead-1"
	ticket.EstimatedCost = 500.0
	ticket.PayerRole = "tenant"

	assert.NoError(t, svc.Create(context.Background(), ticket))

	requested := bus.byName("maintenance.requested")
	if assert.Len(t, requested, 1, "should publish exactly one maintenance.requested event") {
		payload, ok := requested[0].Payload().(contracts.MaintenanceRequestedEventPayload)
		assert.True(t, ok, "payload should be the typed contracts.MaintenanceRequestedEventPayload")
		assert.Equal(t, "tenant", payload.PayerRole)
		assert.Equal(t, ticket.ID, payload.TicketID)
		assert.InDelta(t, 500.0, payload.EstimatedCost, 0.001)
		assert.Equal(t, "lead-1", payload.RequesterLeadID)
		assert.Equal(t, "contract-1", payload.ContractID)
	}
	// Not at Concluído — no completed event should fire on Create.
	assert.Empty(t, bus.byName("maintenance.completed"))
}

func TestMaintenanceService_Create_QuickChargeTicketAlsoPublishesCompleted(t *testing.T) {
	// "Cobrança Avulsa" path: frontend creates a ticket already at
	// Concluído with actual_cost; both requested and completed fire.
	repo := newInMemoryMaintenanceRepo()
	bus := &captureEventBus{}
	svc := service.NewMaintenanceService(repo, bus)

	ticket := maintenance.New(
		"avulsa", "Cobrança avulsa", "prop-1", "contract-1",
		"", "Operator", "admin", "media",
		"Cobrança avulsa via UI", "tenant-1",
	)
	ticket.EstimatedCost = 200.0
	ticket.ActualCost = 200.0
	ticket.PayerRole = "owner"
	ticket.Status = maintenance.StatusConcluido

	assert.NoError(t, svc.Create(context.Background(), ticket))

	assert.Len(t, bus.byName("maintenance.requested"), 1)
	completed := bus.byName("maintenance.completed")
	if assert.Len(t, completed, 1) {
		p := completed[0].Payload().(contracts.MaintenanceCompletedEventPayload)
		assert.Equal(t, "owner", p.PayerRole)
		assert.InDelta(t, 200.0, p.ActualCost, 0.001)
		assert.InDelta(t, 200.0, p.EstimatedCost, 0.001)
	}
}

func TestMaintenanceService_ChangeStatus_ToConcluidoPublishesCompletedEvent(t *testing.T) {
	repo := newInMemoryMaintenanceRepo()
	bus := &captureEventBus{}
	svc := service.NewMaintenanceService(repo, bus)

	ticket := maintenance.New(
		"eletrica", "Reparo", "prop-1", "contract-1",
		"", "Joao", "tenant", "alta",
		"", "tenant-1",
	)
	ticket.PayerRole = "tenant"
	ticket.EstimatedCost = 500.0
	assert.NoError(t, svc.Create(context.Background(), ticket))

	// Move to Em Andamento (allowed by validTransitions).
	mid, err := svc.ChangeStatus(context.Background(), ticket.ID, maintenance.StatusEmAndamento)
	assert.NoError(t, err)
	// Update actual_cost first, then change status to Concluído. Mirrors
	// the real flow where the operator fills the cost field and then hits
	// the "Concluir" button.
	mid.ActualCost = 620.0
	assert.NoError(t, svc.Update(context.Background(), mid))

	final, err := svc.ChangeStatus(context.Background(), ticket.ID, maintenance.StatusConcluido)
	assert.NoError(t, err)
	assert.NotNil(t, final.CompletedAt)
	assert.InDelta(t, 620.0, final.ActualCost, 0.001)

	completed := bus.byName("maintenance.completed")
	if assert.Len(t, completed, 1) {
		p := completed[0].Payload().(contracts.MaintenanceCompletedEventPayload)
		assert.InDelta(t, 620.0, p.ActualCost, 0.001)
		assert.Equal(t, "tenant", p.PayerRole)
	}
}

func TestMaintenanceService_Update_ImplicitTransitionPublishesCompleted(t *testing.T) {
	// Some flows (PUT /maintenance/:id with new status + actual_cost) drive
	// the close through Update, not ChangeStatus. Confirm the event still
	// fires once.
	repo := newInMemoryMaintenanceRepo()
	bus := &captureEventBus{}
	svc := service.NewMaintenanceService(repo, bus)

	ticket := maintenance.New(
		"pintura", "Reparo", "prop-1", "contract-1",
		"", "Joao", "tenant", "media",
		"", "tenant-1",
	)
	ticket.PayerRole = "owner"
	ticket.EstimatedCost = 800.0
	assert.NoError(t, svc.Create(context.Background(), ticket))
	// Clear the requested event so we count completed alone.
	bus.events = nil

	ticket.Status = maintenance.StatusConcluido
	ticket.ActualCost = 800.0
	assert.NoError(t, svc.Update(context.Background(), ticket))

	completed := bus.byName("maintenance.completed")
	assert.Len(t, completed, 1)
}
