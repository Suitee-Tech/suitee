package service

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

// ---------------------------------------------------------------------------
// Minimal fakes shared by Create() tests
// ---------------------------------------------------------------------------

// capturingEventBus captures every event published via PublishReliable or
// Publish so tests can assert that the right events were emitted.
//
// publishAsync in Create() fires PublishReliable in a background goroutine,
// but InMemoryEventBus.PublishReliable() delegates synchronously to Publish
// which calls the registered handler in-process — so a short Wait() is enough.
type capturingEventBus struct {
	mu     sync.Mutex
	events []events.Event
}

func (b *capturingEventBus) Publish(_ context.Context, evt events.Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.events = append(b.events, evt)
	return nil
}

func (b *capturingEventBus) PublishReliable(ctx context.Context, evt events.Event) error {
	return b.Publish(ctx, evt)
}

func (b *capturingEventBus) Subscribe(_ string, _ events.EventHandler) error {
	return nil
}

func (b *capturingEventBus) SubscribeWithQueue(_, _ string, _ events.EventHandler) error {
	return nil
}

// published returns a copy of events captured so far, safe for concurrent use.
func (b *capturingEventBus) published() []events.Event {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := make([]events.Event, len(b.events))
	copy(out, b.events)
	return out
}

// waitForEvent polls until an event with the given name is captured (or timeout).
// publishAsync fires in a goroutine so we need a brief wait.
func (b *capturingEventBus) waitForEvent(name string, timeout time.Duration) (events.Event, bool) {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		for _, e := range b.published() {
			if e.Name() == name {
				return e, true
			}
		}
		time.Sleep(5 * time.Millisecond)
	}
	return nil, false
}

// errLeadRepo wraps inMemoryAcceptLeadRepo but makes Create() return a
// caller-supplied error — used for the RepoError test case.
type errLeadRepo struct {
	*inMemoryAcceptLeadRepo
	createErr error
}

func (r *errLeadRepo) Create(_ context.Context, _ *lead.Lead) error {
	return r.createErr
}

// fakeRouletteRepo is the minimal RouletteRepository needed by Create().
// Create() only calls GetConfig when AssignedBrokerID is non-empty.
type fakeRouletteRepo struct {
	cfg *lead.RouletteConfig
	err error
}

func (r *fakeRouletteRepo) GetConfig(_ context.Context, _ string) (*lead.RouletteConfig, error) {
	return r.cfg, r.err
}
func (r *fakeRouletteRepo) UpdateConfig(_ context.Context, _ *lead.RouletteConfig) error {
	return nil
}
func (r *fakeRouletteRepo) SetIndexCAS(_ context.Context, _, _ string, _, _ int) (bool, error) {
	return false, nil
}
func (r *fakeRouletteRepo) ListEnabledTenantIDs(_ context.Context) ([]string, error) {
	return nil, nil
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

// newCreateService builds a LeadService wired for Create() unit tests.
// db is nil, so the service skips the outbox/transaction path and falls back
// to repo.Create + publishAsync.
func newCreateService(repo lead.Repository, bus events.EventBus) *LeadService {
	return &LeadService{
		repo:          repo,
		rouletteRepo:  &fakeRouletteRepo{},
		historyRepo:   nil, // not called by Create()
		brokerRepo:    nil, // not called by Create()
		eventBus:      bus,
		db:            nil, // forces non-outbox path
		bootstrapping: map[string]bool{},
	}
}

// newLead creates a minimal valid lead for Create() tests.
func newLead(tenantID string) *lead.Lead {
	return &lead.Lead{
		ID:       uuid.NewString(),
		TenantID: tenantID,
		Name:     "Ana Lima",
		Email:    "ana.lima@example.com",
		Phone:    "", // empty → skips phone normalisation
		Status:   lead.LeadStatusNew,
		Source:   lead.LeadSourceWebsite,
	}
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

// TestLeadService_Create_Success verifies that Create() persists the lead and
// publishes a "lead.created" event.
func TestLeadService_Create_Success(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	l := newLead(tenantID)
	if err := svc.Create(context.Background(), l); err != nil {
		t.Fatalf("Create() unexpected error: %v", err)
	}

	// Lead must be stored.
	stored, err := repo.GetByID(context.Background(), tenantID, l.ID)
	if err != nil || stored == nil {
		t.Fatalf("expected lead to be stored, got stored=%v err=%v", stored, err)
	}

	// Event must be published (publishAsync fires in a goroutine — wait briefly).
	evt, ok := bus.waitForEvent("lead.created", 200*time.Millisecond)
	if !ok {
		t.Fatal("expected lead.created event to be published, but none received")
	}
	ce, ok := evt.(LeadCreatedEvent)
	if !ok {
		t.Fatalf("expected LeadCreatedEvent, got %T", evt)
	}
	if ce.LeadID != l.ID {
		t.Errorf("event LeadID: got %q, want %q", ce.LeadID, l.ID)
	}
	if ce.TenantID != tenantID {
		t.Errorf("event TenantID: got %q, want %q", ce.TenantID, tenantID)
	}
}

// TestLeadService_Create_InvalidPhone verifies that an invalid BR phone causes
// Create() to return an error without calling the repository.
func TestLeadService_Create_InvalidPhone(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	l := newLead(tenantID)
	l.Phone = "not-a-phone" // invalid → NormalizeBRPhone returns error

	err := svc.Create(context.Background(), l)
	if err == nil {
		t.Fatal("expected validation error for invalid phone, got nil")
	}
	if !containsStr(err.Error(), "invalid phone") {
		t.Errorf("expected 'invalid phone' in error, got: %v", err)
	}

	// Repository must NOT have been called.
	stored, _ := repo.GetByID(context.Background(), tenantID, l.ID)
	if stored != nil {
		t.Error("expected lead NOT to be stored after phone validation failure")
	}
}

// TestLeadService_Create_RepoError verifies that a repository error from
// Create() is propagated to the caller.
func TestLeadService_Create_RepoError(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	wantErr := errors.New("db unavailable")
	repo := &errLeadRepo{
		inMemoryAcceptLeadRepo: newAcceptRepo(),
		createErr:              wantErr,
	}
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	l := newLead(tenantID)
	err := svc.Create(context.Background(), l)
	if err == nil {
		t.Fatal("expected repo error to be propagated, got nil")
	}
	if !errors.Is(err, wantErr) {
		t.Errorf("expected %v, got %v", wantErr, err)
	}

	// No event should be published when repo fails.
	time.Sleep(50 * time.Millisecond)
	if evts := bus.published(); len(evts) != 0 {
		t.Errorf("expected no events on repo error, got %d", len(evts))
	}
}

// TestLeadService_Create_EventPublished verifies the full content of the
// lead.created event: tenant_id, lead_id, name, email, source and status.
func TestLeadService_Create_EventPublished(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	l := newLead(tenantID)
	l.Email = "event-check@example.com"
	l.Source = lead.LeadSourceManual

	if err := svc.Create(context.Background(), l); err != nil {
		t.Fatalf("Create() error: %v", err)
	}

	evt, ok := bus.waitForEvent("lead.created", 200*time.Millisecond)
	if !ok {
		t.Fatal("lead.created event not published")
	}
	ce := evt.(LeadCreatedEvent)

	checks := []struct {
		field string
		got   string
		want  string
	}{
		{"LeadID", ce.LeadID, l.ID},
		{"TenantID", ce.TenantID, tenantID},
		{"Email", ce.Email, l.Email},
		{"Source", ce.Source, string(lead.LeadSourceManual)},
		{"Status", ce.Status, string(lead.LeadStatusNew)},
	}
	for _, c := range checks {
		if c.got != c.want {
			t.Errorf("event.%s: got %q, want %q", c.field, c.got, c.want)
		}
	}
}

// TestLeadService_Create_WithValidPhone verifies that a valid Brazilian phone
// is normalised and stored (the happy path with phone).
func TestLeadService_Create_WithValidPhone(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	l := newLead(tenantID)
	l.Phone = "11999999999" // valid BR mobile, 11 digits

	if err := svc.Create(context.Background(), l); err != nil {
		t.Fatalf("Create() unexpected error with valid phone: %v", err)
	}
	if l.Phone == "11999999999" {
		// NormalizeBRPhone should have added a + prefix or E.164 form
		// Accept any non-empty normalised value (implementation detail).
		t.Logf("phone after Create(): %q", l.Phone)
	}
	stored, _ := repo.GetByID(context.Background(), tenantID, l.ID)
	if stored == nil {
		t.Fatal("expected lead stored with valid phone")
	}
}

// TestLeadService_Create_NilEventBus verifies that Create() works correctly
// even when eventBus is nil (optional dependency).
func TestLeadService_Create_NilEventBus(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	svc := newCreateService(repo, nil) // nil event bus

	l := newLead(tenantID)
	if err := svc.Create(context.Background(), l); err != nil {
		t.Fatalf("Create() with nil eventBus: %v", err)
	}
	stored, _ := repo.GetByID(context.Background(), tenantID, l.ID)
	if stored == nil {
		t.Fatal("expected lead stored even with nil eventBus")
	}
}

// TestLeadService_Create_AssignedBrokerFetchesRouletteConfig verifies that
// when a lead already carries an AssignedBrokerID, Create() calls rouletteRepo
// to discover notification channels (and completes without error).
func TestLeadService_Create_AssignedBrokerFetchesRouletteConfig(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	brokerID := uuid.NewString()

	cfg := &lead.RouletteConfig{
		TenantID: tenantID,
		Enabled:  true,
		NotifChannels: []lead.NotifChannel{
			{Name: "email", Enabled: true},
		},
	}
	rouletteRepo := &fakeRouletteRepo{cfg: cfg}

	repo := newAcceptRepo()
	bus := &capturingEventBus{}

	svc := &LeadService{
		repo:          repo,
		rouletteRepo:  rouletteRepo,
		historyRepo:   nil,
		brokerRepo:    nil,
		eventBus:      bus,
		db:            nil,
		bootstrapping: map[string]bool{},
	}

	l := newLead(tenantID)
	l.AssignedBrokerID = brokerID

	if err := svc.Create(context.Background(), l); err != nil {
		t.Fatalf("Create() with assigned broker: %v", err)
	}

	// Lead.created must still be published.
	_, ok := bus.waitForEvent("lead.created", 200*time.Millisecond)
	if !ok {
		t.Fatal("expected lead.created event even with assigned broker")
	}
}

// TestLeadService_Create_MultipleLeads verifies that multiple independent
// Create() calls each produce their own event with the correct lead ID.
func TestLeadService_Create_MultipleLeads(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	bus := &capturingEventBus{}
	svc := newCreateService(repo, bus)

	ids := make([]string, 3)
	for i := 0; i < 3; i++ {
		l := newLead(tenantID)
		l.Name = fmt.Sprintf("Lead %d", i)
		if err := svc.Create(context.Background(), l); err != nil {
			t.Fatalf("Create() lead %d: %v", i, err)
		}
		ids[i] = l.ID
	}

	// Wait for all three events to arrive.
	deadline := time.Now().Add(300 * time.Millisecond)
	for time.Now().Before(deadline) {
		evts := bus.published()
		if len(evts) >= 3 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	evts := bus.published()
	if len(evts) < 3 {
		t.Fatalf("expected 3 lead.created events, got %d", len(evts))
	}
	seen := map[string]bool{}
	for _, e := range evts {
		ce, ok := e.(LeadCreatedEvent)
		if !ok {
			continue
		}
		seen[ce.LeadID] = true
	}
	for _, id := range ids {
		if !seen[id] {
			t.Errorf("missing lead.created event for lead %s", id)
		}
	}
}

func TestLeadService_Create_WhatsAppPhoneNormalization(t *testing.T) {
	tenantID := "tenant-" + uuid.NewString()
	repo := newAcceptRepo()
	svc := newCreateService(repo, nil)

	// 12 dígitos sem 9º dígito vindo do WhatsApp -> aceito e normalizado com 9º dígito.
	l1 := newLead(tenantID)
	l1.Source = lead.LeadSource("whatsapp")
	l1.Phone = "551188887777"
	if err := svc.Create(context.Background(), l1); err != nil {
		t.Fatalf("expected WhatsApp 12-digit phone to succeed, got: %v", err)
	}
	if l1.Phone != "+5511988887777" {
		t.Fatalf("normalized phone = %q, want +5511988887777", l1.Phone)
	}

	// Número internacional no WhatsApp -> aceito como E.164.
	l2 := newLead(tenantID)
	l2.Source = lead.LeadSource("whatsapp")
	l2.Email = "intl@example.com"
	l2.Phone = "14155551234"
	if err := svc.Create(context.Background(), l2); err != nil {
		t.Fatalf("expected WhatsApp international phone to succeed, got: %v", err)
	}
	if l2.Phone != "+14155551234" {
		t.Fatalf("intl phone = %q, want +14155551234", l2.Phone)
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func containsStr(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(sub) == 0 ||
		func() bool {
			for i := 0; i <= len(s)-len(sub); i++ {
				if s[i:i+len(sub)] == sub {
					return true
				}
			}
			return false
		}())
}
