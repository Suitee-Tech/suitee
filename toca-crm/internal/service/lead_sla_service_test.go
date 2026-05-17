package service

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// captureRepo only implements the lead.Repository methods that triggerEscalation
// and Patch tests touch. All other methods inherit a nil embedded interface and
// will panic if accidentally invoked — that's a useful guard during refactors.
type captureRepo struct {
	lead.Repository
	updated     []*lead.Lead
	existing    *lead.Lead
	patchCalls  []map[string]interface{}
	patchResult *lead.Lead
	patchOk     bool
}

func (r *captureRepo) Update(_ context.Context, l *lead.Lead) error {
	clone := *l
	r.updated = append(r.updated, &clone)
	return nil
}

func (r *captureRepo) GetByID(_ context.Context, _ string) (*lead.Lead, error) {
	if r.existing == nil {
		return &lead.Lead{}, nil
	}
	clone := *r.existing
	return &clone, nil
}

func (r *captureRepo) Patch(_ context.Context, _, _ string, _ *lead.LeadExpectedVersion, updates map[string]interface{}) (*lead.Lead, bool, error) {
	// Copy the updates map so the assertion sees what the service actually
	// passed in (the caller is allowed to mutate after the call returns).
	clone := make(map[string]interface{}, len(updates))
	for k, v := range updates {
		clone[k] = v
	}
	r.patchCalls = append(r.patchCalls, clone)
	if r.patchResult != nil {
		return r.patchResult, r.patchOk, nil
	}
	return &lead.Lead{}, true, nil
}

// captureBus records every event passed to PublishReliable so tests can assert
// the escalation level transition.
type captureBus struct {
	events.EventBus
	reliable []events.Event
}

func (b *captureBus) PublishReliable(_ context.Context, evt events.Event) error {
	b.reliable = append(b.reliable, evt)
	return nil
}

func TestTriggerEscalation_IncrementsLevelAndEmitsBothBoundaries(t *testing.T) {
	repo := &captureRepo{}
	bus := &captureBus{}
	svc := &LeadSLAService{leadRepo: repo, eventBus: bus}

	l := &lead.Lead{ID: "lead-1", TenantID: "t-1", EscalationLevel: 0}
	cfg := &lead.RouletteConfig{
		MaxEscalations: 3,
		Escalation: []lead.EscalationStep{
			{ID: "s1", Label: "Step 1", Action: "notify_manager"},
			{ID: "s2", Label: "Step 2", Action: "escalate"},
			{ID: "s3", Label: "Step 3", Action: "mark_urgent"},
		},
	}

	for tick := 1; tick <= 3; tick++ {
		svc.triggerEscalation(context.Background(), l, cfg)
	}

	if l.EscalationLevel != 3 {
		t.Fatalf("expected level 3 after 3 ticks, got %d", l.EscalationLevel)
	}
	if len(bus.reliable) != 3 {
		t.Fatalf("expected 3 published events, got %d", len(bus.reliable))
	}
	for i, evt := range bus.reliable {
		e, ok := evt.(LeadEscalatedEvent)
		if !ok {
			t.Fatalf("event %d wrong type %T", i, evt)
		}
		wantPrev, wantNew := i, i+1
		if e.PreviousLevel != wantPrev || e.Level != wantNew {
			t.Fatalf("event %d: prev=%d new=%d, want prev=%d new=%d", i, e.PreviousLevel, e.Level, wantPrev, wantNew)
		}
	}
}

func TestTriggerEscalation_CapsAtMaxAndMarksLost(t *testing.T) {
	repo := &captureRepo{}
	bus := &captureBus{}
	svc := &LeadSLAService{leadRepo: repo, eventBus: bus}

	l := &lead.Lead{ID: "lead-2", TenantID: "t-1", EscalationLevel: 3, Status: lead.LeadStatusPendingAcceptance}
	cfg := &lead.RouletteConfig{
		MaxEscalations: 3,
		Escalation:     []lead.EscalationStep{{ID: "s1", Label: "Step", Action: "notify"}},
	}

	svc.triggerEscalation(context.Background(), l, cfg)

	if l.Status != lead.LeadStatusLost {
		t.Fatalf("expected status LOST after cap, got %s", l.Status)
	}
	if l.EscalationLevel != 3 {
		t.Fatalf("expected level unchanged at cap, got %d", l.EscalationLevel)
	}
	if len(bus.reliable) != 0 {
		t.Fatalf("expected no events when capped, got %d", len(bus.reliable))
	}
}

func TestTriggerEscalation_UsesDefaultWhenCapZero(t *testing.T) {
	repo := &captureRepo{}
	bus := &captureBus{}
	svc := &LeadSLAService{leadRepo: repo, eventBus: bus}

	l := &lead.Lead{ID: "lead-3", TenantID: "t-1", EscalationLevel: lead.DefaultMaxEscalations}
	cfg := &lead.RouletteConfig{
		Escalation: []lead.EscalationStep{{ID: "s1", Label: "Step", Action: "notify"}},
	}

	svc.triggerEscalation(context.Background(), l, cfg)

	if l.Status != lead.LeadStatusLost {
		t.Fatalf("expected status LOST when level >= DefaultMaxEscalations, got %s", l.Status)
	}
}

// quietRouletteRepo lets the worker tick without doing any DB work.
type quietRouletteRepo struct {
	lead.RouletteRepository
	tenants []string
	calls   int
}

func (r *quietRouletteRepo) ListEnabledTenantIDs(_ context.Context) ([]string, error) {
	r.calls++
	return r.tenants, nil
}

func TestRunSLAWorker_StopsOnContextCancel(t *testing.T) {
	prev := SLAWorkerInterval
	SLAWorkerInterval = 10 * time.Millisecond
	t.Cleanup(func() { SLAWorkerInterval = prev })

	repo := &quietRouletteRepo{}
	svc := &LeadSLAService{rouletteRepo: repo}

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		svc.RunSLAWorker(ctx)
		close(done)
	}()

	// Let it tick a few times so we know the loop is alive.
	time.Sleep(40 * time.Millisecond)
	if repo.calls == 0 {
		t.Fatalf("worker never executed CheckSLAViolations")
	}

	cancel()

	select {
	case <-done:
		// expected: worker returned cleanly
	case <-time.After(200 * time.Millisecond):
		t.Fatalf("worker did not stop within 200ms after context cancel")
	}
}

func TestTriggerEscalation_NoOpWithoutSteps(t *testing.T) {
	repo := &captureRepo{}
	bus := &captureBus{}
	svc := &LeadSLAService{leadRepo: repo, eventBus: bus}

	l := &lead.Lead{ID: "lead-4", EscalationLevel: 0}
	cfg := &lead.RouletteConfig{MaxEscalations: 3, Escalation: nil}

	svc.triggerEscalation(context.Background(), l, cfg)

	if l.EscalationLevel != 0 {
		t.Fatalf("expected no change without steps, got %d", l.EscalationLevel)
	}
	if len(bus.reliable) != 0 || len(repo.updated) != 0 {
		t.Fatalf("expected no side effects without steps")
	}
}
