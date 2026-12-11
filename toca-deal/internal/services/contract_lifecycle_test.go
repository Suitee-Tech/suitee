package services_test

import (
	"context"
	"errors"
	"math"
	"sync"
	"testing"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/oginoino/toca/pkg/events"
	pkgevents "github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-deal/internal/domain/contract"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	service "github.com/oginoino/toca/toca-deal/internal/services"
)

// trackingContractRepo stores contracts in a map keyed by ID so we can test
// flows that create or look up multiple contracts (e.g. AmendContract).
// Implements contract.Repository. Not thread-safe (tests are sequential).
type trackingContractRepo struct {
	items map[string]*contract.Contract
}

func newTrackingContractRepo(initial ...*contract.Contract) *trackingContractRepo {
	r := &trackingContractRepo{items: make(map[string]*contract.Contract)}
	for _, c := range initial {
		if c != nil {
			r.items[c.ID] = c
		}
	}
	return r
}

func (m *trackingContractRepo) Create(ctx context.Context, c *contract.Contract) error {
	m.items[c.ID] = c
	return nil
}
func (m *trackingContractRepo) GetByID(ctx context.Context, tenantID, id string) (*contract.Contract, error) {
	return m.items[id], nil
}
func (m *trackingContractRepo) GetByDealID(ctx context.Context, tenantID, dealID string) ([]*contract.Contract, error) {
	out := []*contract.Contract{}
	for _, c := range m.items {
		if c.DealID == dealID {
			out = append(out, c)
		}
	}
	return out, nil
}
func (m *trackingContractRepo) Update(ctx context.Context, c *contract.Contract) error {
	m.items[c.ID] = c
	return nil
}
func (m *trackingContractRepo) UpdateInTx(ctx context.Context, _ *sqlx.Tx, c *contract.Contract) error {
	return m.Update(ctx, c)
}
func (m *trackingContractRepo) Delete(ctx context.Context, id, tenantID string) error {
	delete(m.items, id)
	return nil
}
func (m *trackingContractRepo) List(ctx context.Context, tenantID string, status *contract.Status) ([]*contract.Contract, error) {
	return nil, nil
}
func (m *trackingContractRepo) ListByPropertyID(ctx context.Context, propertyID string) ([]*contract.Contract, error) {
	return nil, nil
}
func (m *trackingContractRepo) ListAutoAdjustDue(ctx context.Context, today time.Time) ([]*contract.Contract, error) {
	out := []*contract.Contract{}
	dateStr := today.Format("2006-01-02")
	for _, c := range m.items {
		if !c.AutoAdjust || c.NextAdjustment == "" {
			continue
		}
		if c.NextAdjustment > dateStr {
			continue
		}
		if c.Status != contract.StatusSigned && c.Status != contract.StatusActive {
			continue
		}
		out = append(out, c)
	}
	return out, nil
}

func (m *trackingContractRepo) ListMissingCRMSnapshot(ctx context.Context, tenantID string) ([]*contract.Contract, error) {
	return nil, nil
}

// capturingEventBus records every event published — both Publish and
// PublishReliable land in `events` so tests can assert what was emitted.
type capturingEventBus struct {
	mu     sync.Mutex
	events []events.Event
}

func (b *capturingEventBus) Publish(ctx context.Context, event events.Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.events = append(b.events, event)
	return nil
}
func (b *capturingEventBus) PublishReliable(ctx context.Context, event events.Event) error {
	return b.Publish(ctx, event)
}
func (b *capturingEventBus) Subscribe(topic string, handler events.EventHandler) error { return nil }
func (b *capturingEventBus) SubscribeWithQueue(_, _ string, _ events.EventHandler) error {
	return nil
}

func (b *capturingEventBus) eventsByName(name string) []events.Event {
	out := []events.Event{}
	for _, e := range b.events {
		if e.Name() == name {
			out = append(out, e)
		}
	}
	return out
}

type stubExitChecker struct {
	ok  bool
	err error
}

func (s *stubExitChecker) HasCompletedExitInspection(_ context.Context, _, _ string) (bool, error) {
	return s.ok, s.err
}

// buildActiveContract returns a SIGNED contract ready for lifecycle action
// tests. Caller can mutate the returned pointer before persisting.
func buildActiveContract(t *testing.T) *contract.Contract {
	t.Helper()
	c := &contract.Contract{
		ID:        "contract-1",
		DealID:    "deal-1",
		TenantID:  "tenant-1",
		Status:    contract.StatusSigned,
		Type:      contract.TypeLocacao,
		StartDate: time.Now().AddDate(-1, 0, 0),
		Value:     1500.00,
		Signatories: []contract.Signatory{
			{ID: "sig-1", Name: "Inquilino", Email: "in@example.com", Role: contract.RoleLocatario},
			{ID: "sig-2", Name: "Locador", Email: "lo@example.com", Role: contract.RoleLocador},
		},
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	end := time.Now().AddDate(1, 0, 0)
	c.EndDate = &end
	return c
}

func TestTerminateContract_HappyPath(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	d, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 1500, "tenant-1")
	dealRepo := &mockDealRepo{d: d}

	svc := service.NewContractService(repo, dealRepo, bus, nil)
	updated, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{
		Reason:                    "rescisão acordada",
		EarlyTerminationFee:       500,
		SecurityDepositReturn:     1500,
		SecurityDepositDeductions: 200,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if updated.Status != contract.StatusTerminated {
		t.Fatalf("status = %q; want TERMINATED", updated.Status)
	}
	if updated.Termination == nil {
		t.Fatal("Termination block missing")
	}
	if updated.Termination.Reason != "rescisão acordada" {
		t.Errorf("Termination.Reason = %q; want rescisão acordada", updated.Termination.Reason)
	}
	if updated.Termination.EarlyTerminationFee != 500 {
		t.Errorf("EarlyTerminationFee = %v; want 500", updated.Termination.EarlyTerminationFee)
	}
	if updated.Termination.SecurityDepositDeductions != 200 {
		t.Errorf("SecurityDepositDeductions = %v; want 200", updated.Termination.SecurityDepositDeductions)
	}
	evs := bus.eventsByName("contract.terminated")
	if len(evs) != 1 {
		t.Fatalf("got %d contract.terminated events; want 1", len(evs))
	}
}

func TestTerminateContract_NotFound(t *testing.T) {
	repo := newTrackingContractRepo()
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	_, err := svc.TerminateContract(context.Background(), "tenant-1", "missing", service.TerminateContractRequest{Reason: "x"})
	if err == nil || err.Error() != "contract not found" {
		t.Fatalf("err = %v; want contract not found", err)
	}
}

func TestTerminateContract_AlreadyTerminated(t *testing.T) {
	c := buildActiveContract(t)
	c.Status = contract.StatusTerminated
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	_, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{Reason: "x"})
	if err == nil || err.Error() != "contract already terminated" {
		t.Fatalf("err = %v; want contract already terminated", err)
	}
}

func TestTerminateContract_ExitInspectionGate(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	svc.WithExitInspectionChecker(&stubExitChecker{ok: false})

	_, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{
		Reason:                "fim natural",
		RequireExitInspection: true,
	})
	if !errors.Is(err, service.ErrExitInspectionRequired) {
		t.Fatalf("err = %v; want ErrExitInspectionRequired", err)
	}

	// Now flip checker to ok=true — should proceed.
	svc.WithExitInspectionChecker(&stubExitChecker{ok: true})
	if _, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{
		Reason:                "fim natural",
		RequireExitInspection: true,
	}); err != nil {
		t.Fatalf("unexpected error after checker passed: %v", err)
	}
}

func TestReadjustContract_ByIndex(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 1000
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	updated, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		IndexName:      "IPCA",
		IndexValue:     5, // 5%
		EffectiveFrom:  time.Now(),
		NextAdjustment: "2027-05-01",
		Mode:           "manual",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got := updated.Value; got != 1050 {
		t.Errorf("Value = %v; want 1050", got)
	}
	if updated.AdjustIndex != "IPCA" {
		t.Errorf("AdjustIndex = %q; want IPCA", updated.AdjustIndex)
	}
	if len(updated.Adjustments) != 1 {
		t.Fatalf("Adjustments len = %d; want 1", len(updated.Adjustments))
	}
	entry := updated.Adjustments[0]
	if entry.PreviousValue != 1000 || entry.NewValue != 1050 {
		t.Errorf("Adjustment values: prev=%v new=%v; want 1000→1050", entry.PreviousValue, entry.NewValue)
	}
	if entry.Mode != "manual" {
		t.Errorf("Adjustment.Mode = %q; want manual", entry.Mode)
	}
	if updated.NextAdjustment != "2027-05-01" {
		t.Errorf("NextAdjustment = %q; want 2027-05-01", updated.NextAdjustment)
	}
	evs := bus.eventsByName("contract.readjusted")
	if len(evs) != 1 {
		t.Fatalf("got %d contract.readjusted events; want 1", len(evs))
	}
}

func TestReadjustContract_RoundsToCents(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 3000
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	// 3000 * (1 + 10/100) in raw IEEE-754 float64 is 3300.0000000000005.
	// ReadjustContract must round to 2 decimal places so persisted contract value,
	// history entry, and emitted event payload carry exact 3300.00.
	updated, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		IndexName:  "IPCA",
		IndexValue: 10,
		Mode:       "manual",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if math.Float64bits(updated.Value) != math.Float64bits(3300) {
		t.Fatalf("Value = %.17g; want exact 3300", updated.Value)
	}
	if math.Float64bits(updated.Adjustments[0].NewValue) != math.Float64bits(3300) {
		t.Errorf("Adjustments[0].NewValue = %.17g; want exact 3300", updated.Adjustments[0].NewValue)
	}
	evs := bus.eventsByName("contract.readjusted")
	if len(evs) != 1 {
		t.Fatalf("got %d contract.readjusted events; want 1", len(evs))
	}
	payload, ok := evs[0].(pkgevents.ContractReadjustedEvent)
	if !ok {
		t.Fatalf("event type = %T; want pkgevents.ContractReadjustedEvent", evs[0])
	}
	if math.Float64bits(payload.Data.NewValue) != math.Float64bits(3300) {
		t.Errorf("Event.NewValue = %.17g; want exact 3300", payload.Data.NewValue)
	}

	// Explicit new_value with sub-cent noise also rounds to cents.
	updated2, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		NewValue: 3300.129,
	})
	if err != nil {
		t.Fatalf("unexpected error on explicit new_value: %v", err)
	}
	if math.Float64bits(updated2.Value) != math.Float64bits(3300.13) {
		t.Errorf("explicit NewValue = %.17g; want 3300.13", updated2.Value)
	}
}

func TestReadjustContract_ByValue(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 1000
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	updated, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		NewValue: 1200,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if updated.Value != 1200 {
		t.Errorf("Value = %v; want 1200", updated.Value)
	}
}

func TestReadjustContract_RequiresValueOrIndex(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	_, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{})
	if err == nil || err.Error() != "readjust requires new_value or index_value" {
		t.Fatalf("err = %v; want validation error", err)
	}
}

func TestReadjustContract_AutoModeIsRecorded(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 2000
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	updated, err := svc.ReadjustContract(context.Background(), "tenant-1", c.ID, service.ReadjustContractRequest{
		IndexName:  "IPCA",
		IndexValue: 3,
		Mode:       "auto",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if updated.Adjustments[0].Mode != "auto" {
		t.Errorf("Mode = %q; want auto", updated.Adjustments[0].Mode)
	}
	if updated.Adjustments[0].TriggeredBy != "scheduler" {
		t.Errorf("TriggeredBy = %q; want scheduler (auto mode falls back from system)", updated.Adjustments[0].TriggeredBy)
	}
}

func TestRunAutoReadjustments(t *testing.T) {
	today := time.Date(2026, 5, 18, 0, 0, 0, 0, time.UTC)
	dueContract := buildActiveContract(t)
	dueContract.ID = "due"
	dueContract.AutoAdjust = true
	dueContract.NextAdjustment = "2026-05-01" // past — due
	dueContract.AdjustIndex = "IGPM"
	dueContract.Value = 1000

	notDue := buildActiveContract(t)
	notDue.ID = "notdue"
	notDue.AutoAdjust = true
	notDue.NextAdjustment = "2027-01-01" // future — skip

	manualOnly := buildActiveContract(t)
	manualOnly.ID = "manual"
	manualOnly.AutoAdjust = false // skip
	manualOnly.NextAdjustment = "2026-05-01"

	repo := newTrackingContractRepo(dueContract, notDue, manualOnly)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	count, err := svc.RunAutoReadjustments(context.Background(), today, 4.5) // 4.5%
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if count != 1 {
		t.Fatalf("count = %d; want 1 (only the due contract)", count)
	}
	got, _ := repo.GetByID(context.Background(), "tenant-1", "due")
	if got.Value <= 1000 {
		t.Errorf("due contract value = %v; want > 1000 after readjustment", got.Value)
	}
	// NextAdjustment rolled forward by one year.
	if got.NextAdjustment != "2027-05-01" {
		t.Errorf("NextAdjustment = %q; want 2027-05-01", got.NextAdjustment)
	}
}

func TestRunAutoReadjustments_NoIndexConfigured(t *testing.T) {
	today := time.Date(2026, 5, 18, 0, 0, 0, 0, time.UTC)
	c := buildActiveContract(t)
	c.ID = "due"
	c.AutoAdjust = true
	c.NextAdjustment = "2026-05-01"
	c.Value = 1000

	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	count, err := svc.RunAutoReadjustments(context.Background(), today, 0) // unset
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if count != 0 {
		t.Errorf("count = %d; want 0 when defaultIndexValue is zero", count)
	}
}

func TestAmendContract_InheritsFromOriginal(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 1500
	c.SecurityDeposit = 3000
	c.AdjustIndex = "IGPM"
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	amendment, err := svc.AmendContract(context.Background(), "tenant-1", c.ID, service.AmendContractRequest{
		Reason: "extensão de prazo",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if amendment.Status != contract.StatusDraft {
		t.Errorf("Status = %q; want DRAFT", amendment.Status)
	}
	if amendment.AmendsContractID != c.ID {
		t.Errorf("AmendsContractID = %q; want %q", amendment.AmendsContractID, c.ID)
	}
	if amendment.Value != 1500 || amendment.SecurityDeposit != 3000 || amendment.AdjustIndex != "IGPM" {
		t.Errorf("amendment did not inherit unchanged fields: %+v", amendment)
	}
	if len(amendment.Signatories) != len(c.Signatories) {
		t.Errorf("Signatories cloned len = %d; want %d", len(amendment.Signatories), len(c.Signatories))
	}
	for _, s := range amendment.Signatories {
		if s.Status == contract.SignatoryStatusSigned {
			t.Error("cloned signatory should not carry signed status from original")
		}
	}

	original, _ := repo.GetByID(context.Background(), "tenant-1", c.ID)
	if len(original.Amendments) != 1 || original.Amendments[0].NewContractID != amendment.ID {
		t.Errorf("original.Amendments not updated correctly: %+v", original.Amendments)
	}

	evs := bus.eventsByName("contract.amended")
	if len(evs) != 1 {
		t.Fatalf("got %d contract.amended events; want 1", len(evs))
	}
}

func TestAmendContract_OverridesFromRequest(t *testing.T) {
	c := buildActiveContract(t)
	c.Value = 1500
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	auto := true
	amendment, err := svc.AmendContract(context.Background(), "tenant-1", c.ID, service.AmendContractRequest{
		Reason:     "reajuste e extensão",
		Value:      2000,
		AutoAdjust: &auto,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if amendment.Value != 2000 {
		t.Errorf("Value = %v; want 2000", amendment.Value)
	}
	if !amendment.AutoAdjust {
		t.Errorf("AutoAdjust = false; want true")
	}
}

func TestAmendContract_RequiresActiveOriginal(t *testing.T) {
	c := buildActiveContract(t)
	c.Status = contract.StatusDraft
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	_, err := svc.AmendContract(context.Background(), "tenant-1", c.ID, service.AmendContractRequest{Reason: "x"})
	if err == nil {
		t.Fatal("expected error amending DRAFT contract")
	}
}

func TestAmendContract_RequiresReason(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	_, err := svc.AmendContract(context.Background(), "tenant-1", c.ID, service.AmendContractRequest{})
	if err == nil || err.Error() != "amendment reason is required" {
		t.Fatalf("err = %v; want amendment reason is required", err)
	}
}

func TestAmendContract_ChainedAmendmentAllowedOnSignedAmendment(t *testing.T) {
	original := buildActiveContract(t)
	original.ID = "orig-1"
	original.CustomerID = "cust-1"
	original.Value = 1500
	repo := newTrackingContractRepo(original)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	a1, err := svc.AmendContract(context.Background(), "tenant-1", original.ID, service.AmendContractRequest{
		Reason: "1º aditivo",
		Value:  1800,
	})
	if err != nil {
		t.Fatalf("first AmendContract failed: %v", err)
	}
	if a1.CustomerID != "cust-1" {
		t.Errorf("CustomerID = %q; want cust-1", a1.CustomerID)
	}

	// Simulate signature finishing on A1 -> marks original as SUPERSEDED and A1 active.
	a1.Status = contract.StatusSigned
	_ = repo.Update(context.Background(), a1)
	if err := svc.SupersedeOriginalOnAmendmentSigned(context.Background(), a1); err != nil {
		t.Fatalf("SupersedeOriginalOnAmendmentSigned failed: %v", err)
	}

	// Chained 2nd amendment from signed A1 should inherit A1's value and link back to A1.
	a2, err := svc.AmendContract(context.Background(), "tenant-1", a1.ID, service.AmendContractRequest{
		Reason: "2º aditivo",
	})
	if err != nil {
		t.Fatalf("chained AmendContract on signed amendment failed: %v", err)
	}
	if a2.AmendsContractID != a1.ID {
		t.Errorf("AmendsContractID = %q; want %q", a2.AmendsContractID, a1.ID)
	}
	if a2.Value != 1800 {
		t.Errorf("Value = %v; want inherited 1800", a2.Value)
	}

	// Signing A2 moves A1 to SUPERSEDED.
	a2.Status = contract.StatusSigned
	_ = repo.Update(context.Background(), a2)
	if err := svc.SupersedeOriginalOnAmendmentSigned(context.Background(), a2); err != nil {
		t.Fatalf("SupersedeOriginalOnAmendmentSigned(a2) failed: %v", err)
	}
	gotA1, _ := repo.GetByID(context.Background(), "tenant-1", a1.ID)
	if gotA1.Status != contract.StatusSuperseded {
		t.Errorf("A1 status = %q; want SUPERSEDED", gotA1.Status)
	}
}

func TestAmendContract_RejectsDuplicateInFlightAmendment(t *testing.T) {
	original := buildActiveContract(t)
	original.ID = "orig-1"
	repo := newTrackingContractRepo(original)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	if _, err := svc.AmendContract(context.Background(), "tenant-1", original.ID, service.AmendContractRequest{Reason: "1º"}); err != nil {
		t.Fatalf("unexpected error creating first amendment: %v", err)
	}
	if _, err := svc.AmendContract(context.Background(), "tenant-1", original.ID, service.AmendContractRequest{Reason: "duplicado"}); err == nil || err.Error() != "an amendment is already in progress for this contract" {
		t.Fatalf("err = %v; want duplicate in-flight amendment error", err)
	}
}

func TestSupersedeOriginalOnAmendmentSigned(t *testing.T) {
	original := buildActiveContract(t)
	original.ID = "orig-1"
	original.Status = contract.StatusActive
	original.Amendments = []contract.AmendmentEntry{
		{NewContractID: "amend-1", CreatedAt: time.Now(), Reason: "x"},
	}
	amendment := buildActiveContract(t)
	amendment.ID = "amend-1"
	amendment.AmendsContractID = "orig-1"
	amendment.Status = contract.StatusSigned

	repo := newTrackingContractRepo(original, amendment)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)

	if err := svc.SupersedeOriginalOnAmendmentSigned(context.Background(), amendment); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	got, _ := repo.GetByID(context.Background(), "tenant-1", "orig-1")
	if got.Status != contract.StatusSuperseded {
		t.Errorf("original status = %q; want SUPERSEDED", got.Status)
	}
	if got.Amendments[0].SupersededAt == nil {
		t.Error("Amendments[0].SupersededAt should be set")
	}
}

func TestSignContract_InternalSignatureSupersedesOriginalOnAmendment(t *testing.T) {
	original := buildActiveContract(t)
	original.ID = "orig-1"
	original.DealID = "deal-1"
	repo := newTrackingContractRepo(original)
	d, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 2500, "tenant-1")
	d.ID = "deal-1"
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{d: d}, bus, nil)

	amendment, err := svc.AmendContract(context.Background(), "tenant-1", original.ID, service.AmendContractRequest{
		Reason: "reajuste contratual",
		Value:  2700,
	})
	if err != nil {
		t.Fatalf("AmendContract: %v", err)
	}
	for _, sig := range append([]contract.Signatory(nil), amendment.Signatories...) {
		if _, err := svc.SignContract(context.Background(), "tenant-1", amendment.ID, sig.ID, "assinatura", service.SignerIdentity{AccountID: sig.ID}); err != nil {
			t.Fatalf("SignContract(%s): %v", sig.ID, err)
		}
	}

	gotOrig, _ := repo.GetByID(context.Background(), "tenant-1", original.ID)
	if gotOrig.Status != contract.StatusSuperseded {
		t.Errorf("original status = %q; want SUPERSEDED", gotOrig.Status)
	}
	if gotOrig.Amendments[0].SupersededAt == nil {
		t.Error("expected SupersededAt stamped via SignContract")
	}
	evs := bus.eventsByName("deal.contract.signed")
	if len(evs) != 1 {
		t.Fatalf("got %d deal.contract.signed events; want 1", len(evs))
	}
	signedPayload, ok := evs[0].(contract.ContractSignedEvent)
	if !ok {
		t.Fatalf("unexpected event type %T", evs[0])
	}
	if signedPayload.Data.AmendsContractID != original.ID || signedPayload.Data.Value != 2700 {
		t.Errorf("signed payload = %+v; want amends=%q value=2700", signedPayload.Data, original.ID)
	}
}

func TestSupersedeOriginalOnAmendmentSigned_NoopForNonAmendment(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	svc := service.NewContractService(repo, &mockDealRepo{}, &capturingEventBus{}, nil)
	// signed contract with no AmendsContractID — should be a no-op.
	if err := svc.SupersedeOriginalOnAmendmentSigned(context.Background(), c); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func (m *trackingContractRepo) UpdateIfUnchanged(ctx context.Context, c *contract.Contract, _ time.Time) error {
	return m.Update(ctx, c)
}

type mapPayloadEvent struct {
	name    string
	payload map[string]interface{}
}

func (e mapPayloadEvent) EventID() string      { return "evt-test" }
func (e mapPayloadEvent) Name() string         { return e.name }
func (e mapPayloadEvent) Payload() interface{} { return e.payload }

func TestSendDistratoForSignature_RequiresTerminatedAndPreventsDuplicates(t *testing.T) {
	active := buildActiveContract(t)
	repo := newTrackingContractRepo(active)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", active.ID, service.SendDistratoRequest{}); !errors.Is(err, service.ErrDistratoNotTerminated) {
		t.Fatalf("expected ErrDistratoNotTerminated on active contract, got %v", err)
	}

	if _, err := svc.TerminateContract(context.Background(), "tenant-1", active.ID, service.TerminateContractRequest{
		Reason: "acordo entre as partes",
	}); err != nil {
		t.Fatalf("TerminateContract: %v", err)
	}

	sent, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", active.ID, service.SendDistratoRequest{})
	if err != nil {
		t.Fatalf("SendDistratoForSignature: %v", err)
	}
	if sent.Status != contract.StatusTerminated {
		t.Fatalf("Contract.Status = %q; want TERMINATED", sent.Status)
	}
	if sent.Termination == nil || sent.Termination.DistratoStatus != contract.DistratoStatusPending {
		t.Fatalf("DistratoStatus = %+v; want PENDING", sent.Termination)
	}

	reqs := bus.eventsByName("signature.requested")
	if len(reqs) != 1 {
		t.Fatalf("got %d signature.requested events; want 1", len(reqs))
	}
	sigReq, ok := reqs[0].(pkgevents.SignatureRequestedEvent)
	if !ok {
		t.Fatalf("unexpected event type %T", reqs[0])
	}
	if sigReq.Data.Kind != "distrato" {
		t.Errorf("SignatureRequested.Kind = %q; want distrato", sigReq.Data.Kind)
	}
	if len(sigReq.Data.Signers) != len(active.Signatories) {
		t.Errorf("Signers count = %d; want %d", len(sigReq.Data.Signers), len(active.Signatories))
	}

	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", active.ID, service.SendDistratoRequest{}); !errors.Is(err, service.ErrDistratoPending) {
		t.Fatalf("expected ErrDistratoPending on duplicate send, got %v", err)
	}
}

func TestDistratoSubscriberLifecycle_KeepsContractTerminatedWithoutContractSigned(t *testing.T) {
	c := buildActiveContract(t)
	repo := newTrackingContractRepo(c)
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{}, bus, nil)

	if _, err := svc.TerminateContract(context.Background(), "tenant-1", c.ID, service.TerminateContractRequest{Reason: "distrato amigável"}); err != nil {
		t.Fatalf("TerminateContract: %v", err)
	}
	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", c.ID, service.SendDistratoRequest{}); err != nil {
		t.Fatalf("SendDistratoForSignature: %v", err)
	}

	startedH := service.NewEnvelopeStartedHandler(svc)
	refusedH := service.NewSignatureRefusedHandler(svc)
	expiredH := service.NewSignatureExpiredHandler(svc)
	finishedH := service.NewEnvelopeFinishedHandler(svc)

	// 1. Envelope started records external envelope ID without leaving TERMINATED
	if err := startedH(context.Background(), mapPayloadEvent{
		name: "signature.envelope_started",
		payload: map[string]interface{}{
			"tenant_id":            "tenant-1",
			"contract_id":          c.ID,
			"external_envelope_id": "env-distrato-1",
			"kind":                 "distrato",
		},
	}); err != nil {
		t.Fatalf("startedH: %v", err)
	}
	cur, _ := repo.GetByID(context.Background(), "tenant-1", c.ID)
	if cur.Status != contract.StatusTerminated || cur.Termination.DistratoExternalEnvelopeID != "env-distrato-1" {
		t.Fatalf("unexpected state after started: status=%q term=%+v", cur.Status, cur.Termination)
	}

	// 2. Refusal updates DistratoStatus=REFUSED without reopening contract to DRAFT
	if err := refusedH(context.Background(), mapPayloadEvent{
		name: "signature.refused",
		payload: map[string]interface{}{
			"tenant_id":            "tenant-1",
			"contract_id":          c.ID,
			"external_envelope_id": "env-distrato-1",
			"kind":                 "distrato",
			"reason":               "ajustar valor da multa",
		},
	}); err != nil {
		t.Fatalf("refusedH: %v", err)
	}
	cur, _ = repo.GetByID(context.Background(), "tenant-1", c.ID)
	if cur.Status != contract.StatusTerminated {
		t.Fatalf("contract reopened on distrato refusal: status=%q", cur.Status)
	}
	if cur.Termination.DistratoStatus != contract.DistratoStatusRefused || cur.Termination.DistratoFailureReason != "ajustar valor da multa" {
		t.Fatalf("unexpected refusal state: %+v", cur.Termination)
	}

	// 3. Operator can resend distrato after refusal; then expiration sets EXPIRED while keeping TERMINATED
	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", c.ID, service.SendDistratoRequest{}); err != nil {
		t.Fatalf("resend SendDistratoForSignature: %v", err)
	}
	if err := expiredH(context.Background(), mapPayloadEvent{
		name: "signature.expired",
		payload: map[string]interface{}{
			"tenant_id":            "tenant-1",
			"contract_id":          c.ID,
			"external_envelope_id": "env-distrato-2",
			"kind":                 "distrato",
		},
	}); err != nil {
		t.Fatalf("expiredH: %v", err)
	}
	cur, _ = repo.GetByID(context.Background(), "tenant-1", c.ID)
	if cur.Status != contract.StatusTerminated || cur.Termination.DistratoStatus != contract.DistratoStatusExpired {
		t.Fatalf("unexpected state after expiration: status=%q term=%+v", cur.Status, cur.Termination)
	}

	// 4. Resend and complete signature: marks DistratoStatus=SIGNED, never emits deal.contract.signed
	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", c.ID, service.SendDistratoRequest{}); err != nil {
		t.Fatalf("third SendDistratoForSignature: %v", err)
	}
	if err := finishedH(context.Background(), mapPayloadEvent{
		name: "signature.envelope_finished",
		payload: map[string]interface{}{
			"tenant_id":            "tenant-1",
			"contract_id":          c.ID,
			"external_envelope_id": "env-distrato-3",
			"kind":                 "distrato",
			"finished_at":          "2026-12-10T21:00:00Z",
			"signed_document_url":  "https://cdn.example/signed-distrato.pdf",
		},
	}); err != nil {
		t.Fatalf("finishedH: %v", err)
	}
	cur, _ = repo.GetByID(context.Background(), "tenant-1", c.ID)
	if cur.Status != contract.StatusTerminated {
		t.Fatalf("Contract.Status changed to %q; want TERMINATED", cur.Status)
	}
	if cur.Termination.DistratoStatus != contract.DistratoStatusSigned || cur.Termination.DistratoSignedURL != "https://cdn.example/signed-distrato.pdf" || cur.Termination.DistratoSignedAt == nil {
		t.Fatalf("unexpected signed distrato state: %+v", cur.Termination)
	}
	if signedEvents := bus.eventsByName("deal.contract.signed"); len(signedEvents) != 0 {
		t.Fatalf("distrato completion must not emit deal.contract.signed, got %d", len(signedEvents))
	}
	if _, err := svc.SendDistratoForSignature(context.Background(), "tenant-1", c.ID, service.SendDistratoRequest{}); !errors.Is(err, service.ErrDistratoAlreadySigned) {
		t.Fatalf("expected ErrDistratoAlreadySigned after signing, got %v", err)
	}
}

func TestAmendContract_AllowsRenewingExpiredRentalAndSupersedesOnSign(t *testing.T) {
	original := buildActiveContract(t)
	original.ID = "orig-expired-rent"
	original.DealID = "deal-expired-rent"
	original.Status = contract.StatusExpired
	repo := newTrackingContractRepo(original)
	d, _ := deal.New(deal.TypeRent, "prop-1", "owner-1", "cust-1", "broker-1", 2600, "tenant-1")
	d.ID = "deal-expired-rent"
	bus := &capturingEventBus{}
	svc := service.NewContractService(repo, &mockDealRepo{d: d}, bus, nil)

	renewalStart := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	renewalEnd := time.Date(2028, 1, 1, 0, 0, 0, 0, time.UTC)
	renewal, err := svc.AmendContract(context.Background(), "tenant-1", original.ID, service.AmendContractRequest{
		Reason:    "Renovação após vencimento",
		StartDate: &renewalStart,
		EndDate:   &renewalEnd,
		Value:     2900,
	})
	if err != nil {
		t.Fatalf("AmendContract on expired rental failed: %v", err)
	}
	if renewal.AmendsContractID != original.ID || renewal.Value != 2900 {
		t.Fatalf("unexpected renewal contract: %+v", renewal)
	}

	for _, sig := range append([]contract.Signatory(nil), renewal.Signatories...) {
		if _, err := svc.SignContract(context.Background(), "tenant-1", renewal.ID, sig.ID, "sig", service.SignerIdentity{AccountID: sig.ID}); err != nil {
			t.Fatalf("SignContract(%s): %v", sig.ID, err)
		}
	}

	updatedOrig, _ := repo.GetByID(context.Background(), "tenant-1", original.ID)
	if updatedOrig.Status != contract.StatusSuperseded {
		t.Errorf("expired rental status = %q after signing linked renewal; want SUPERSEDED", updatedOrig.Status)
	}

	// Non-rental EXPIRED contracts still cannot be amended directly.
	expiredSale := buildActiveContract(t)
	expiredSale.ID = "orig-expired-sale"
	expiredSale.Type = contract.TypeVenda
	expiredSale.Status = contract.StatusExpired
	_ = repo.Create(context.Background(), expiredSale)
	if _, err := svc.AmendContract(context.Background(), "tenant-1", expiredSale.ID, service.AmendContractRequest{Reason: "x"}); err == nil {
		t.Fatal("expected error amending expired sale contract")
	}
}
