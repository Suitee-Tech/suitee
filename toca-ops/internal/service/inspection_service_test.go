package service_test

import (
	"context"
	"sync"
	"testing"
	"time"

	pkgevents "github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
	"github.com/oginoino/toca/toca-ops/internal/service"
	"github.com/stretchr/testify/assert"
)

type inMemoryInspectionRepo struct {
	mu          sync.Mutex
	inspections map[string]*inspection.Inspection
}

func newInMemoryInspectionRepo() *inMemoryInspectionRepo {
	return &inMemoryInspectionRepo{inspections: make(map[string]*inspection.Inspection)}
}

func (r *inMemoryInspectionRepo) Create(ctx context.Context, i *inspection.Inspection) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *i
	r.inspections[i.ID] = &cp
	return nil
}

func (r *inMemoryInspectionRepo) GetByID(ctx context.Context, id string) (*inspection.Inspection, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	t, ok := r.inspections[id]
	if !ok {
		return nil, nil
	}
	cp := *t
	return &cp, nil
}

func (r *inMemoryInspectionRepo) Update(ctx context.Context, i *inspection.Inspection) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	cp := *i
	r.inspections[i.ID] = &cp
	return nil
}

func (r *inMemoryInspectionRepo) Delete(ctx context.Context, id string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.inspections, id)
	return nil
}

func (r *inMemoryInspectionRepo) List(ctx context.Context, f inspection.ListFilter) ([]*inspection.Inspection, int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]*inspection.Inspection, 0)
	for _, i := range r.inspections {
		if f.TenantID != "" && i.TenantID != f.TenantID {
			continue
		}
		if f.ContractID != "" && i.ContractID != f.ContractID {
			continue
		}
		if f.Type != "" && i.Type != f.Type {
			continue
		}
		if f.Status != "" && i.Status != f.Status {
			continue
		}
		cp := *i
		out = append(out, &cp)
	}
	return out, int64(len(out)), nil
}

func TestInspectionService_Create_PublishesScheduledEvent(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := service.NewInspectionService(repo, bus)

	scheduled := time.Date(2026, 6, 1, 10, 0, 0, 0, time.UTC)
	insp := inspection.New("prop-1", "contract-1", inspection.TypeEntry, "ins-1", "Maria", "tenant-1", scheduled)

	assert.NoError(t, svc.Create(context.Background(), insp))

	scheduledEvts := bus.byName("inspection.scheduled")
	if assert.Len(t, scheduledEvts, 1) {
		p := scheduledEvts[0].Payload().(contracts.InspectionScheduledEventPayload)
		assert.Equal(t, "contract-1", p.ContractID)
		assert.Equal(t, "ENTRY", p.Type)
		assert.Equal(t, "ins-1", p.InspectorID)
	}
	assert.Empty(t, bus.byName("inspection.completed"))
}

func TestInspectionService_CreateScheduled_DeterministicIDAndIdempotent(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := service.NewInspectionService(repo, bus)

	derivedID := pkgevents.DeriveNotificationID("contract-99", "inspection.entry")
	insp := inspection.New("prop-1", "contract-99", inspection.TypeEntry, "", "", "tenant-1", time.Now())
	assert.NoError(t, svc.CreateScheduled(context.Background(), derivedID, insp))

	// Re-run with same id → must no-op.
	insp2 := inspection.New("prop-1", "contract-99", inspection.TypeEntry, "", "", "tenant-1", time.Now())
	assert.NoError(t, svc.CreateScheduled(context.Background(), derivedID, insp2))

	assert.Len(t, bus.byName("inspection.scheduled"), 1, "second CreateScheduled should be idempotent")
	stored, err := repo.GetByID(context.Background(), derivedID)
	assert.NoError(t, err)
	assert.NotNil(t, stored)
}

func TestInspectionService_Update_ToConcluidaPublishesCompleted(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := service.NewInspectionService(repo, bus)

	insp := inspection.New("prop-1", "contract-1", inspection.TypeExit, "ins-1", "Maria", "tenant-1", time.Now())
	assert.NoError(t, svc.Create(context.Background(), insp))
	bus.events = nil // forget the scheduled event

	// Mutate via a fresh copy so the in-memory repo can detect transition.
	updated := *insp
	updated.Status = inspection.StatusConcluida
	updated.ReportURL = "https://docs.example/laudo-saida.pdf"
	updated.Findings = []inspection.Finding{
		{Room: "Sala", Description: "Tudo ok", Condition: inspection.ConditionBom, Photos: []string{}},
		{Room: "Cozinha", Description: "Pia trincada", Condition: inspection.ConditionRuim, Photos: []string{"https://photo"}},
	}
	assert.NoError(t, svc.Update(context.Background(), &updated))

	completed := bus.byName("inspection.completed")
	if assert.Len(t, completed, 1) {
		p := completed[0].Payload().(contracts.InspectionCompletedEventPayload)
		assert.Equal(t, "EXIT", p.Type)
		assert.Equal(t, "https://docs.example/laudo-saida.pdf", p.ReportURL)
		assert.Equal(t, 2, p.FindingsCount)
		assert.True(t, p.HasDamage, "HasDamage should be true when any finding is not Bom")
	}
}

func TestInspectionService_Update_NoReportURL_NoCompletedEvent(t *testing.T) {
	repo := newInMemoryInspectionRepo()
	bus := &captureEventBus{}
	svc := service.NewInspectionService(repo, bus)

	insp := inspection.New("prop-1", "contract-1", inspection.TypeEntry, "", "", "tenant-1", time.Now())
	assert.NoError(t, svc.Create(context.Background(), insp))
	bus.events = nil

	updated := *insp
	updated.Status = inspection.StatusConcluida
	// no ReportURL — should NOT fire completed (gates downstream Document creation).
	assert.NoError(t, svc.Update(context.Background(), &updated))

	assert.Empty(t, bus.byName("inspection.completed"))
}
