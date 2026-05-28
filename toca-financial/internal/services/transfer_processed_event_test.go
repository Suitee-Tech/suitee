package services

import (
	"context"
	"sync"
	"testing"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-financial/internal/domain/transfer"
)

// captureBus é um events.EventBus mínimo que captura tudo publicado
// em memória — suficiente para asserts no PublishReliable que o
// transfer_service faz no path de Process.
type captureBus struct {
	mu        sync.Mutex
	published []events.Event
}

func (b *captureBus) Publish(ctx context.Context, evt events.Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.published = append(b.published, evt)
	return nil
}
func (b *captureBus) PublishReliable(ctx context.Context, evt events.Event) error {
	return b.Publish(ctx, evt)
}
func (b *captureBus) Subscribe(eventName string, handler events.EventHandler) error {
	return nil
}
func (b *captureBus) SubscribeWithQueue(queue, eventName string, handler events.EventHandler) error {
	return nil
}
func (b *captureBus) Close() error { return nil }

func (b *captureBus) get() []events.Event {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := make([]events.Event, len(b.published))
	copy(out, b.published)
	return out
}

// captureRepo é uma transfer.RepositoryInterface in-memory.
type captureRepo struct {
	store map[string]*transfer.OwnerTransfer
}

func newCaptureRepo(seed ...*transfer.OwnerTransfer) *captureRepo {
	r := &captureRepo{store: map[string]*transfer.OwnerTransfer{}}
	for _, t := range seed {
		r.store[t.ID] = t
	}
	return r
}

func (r *captureRepo) Create(ctx context.Context, t *transfer.OwnerTransfer) error {
	r.store[t.ID] = t
	return nil
}
func (r *captureRepo) GetByID(ctx context.Context, tenantID, id string) (*transfer.OwnerTransfer, error) {
	if t, ok := r.store[id]; ok && (tenantID == "" || t.TenantID == tenantID) {
		return t, nil
	}
	return nil, nil
}
func (r *captureRepo) Update(ctx context.Context, t *transfer.OwnerTransfer) error {
	r.store[t.ID] = t
	return nil
}
func (r *captureRepo) List(ctx context.Context, tenantID, contractID, ownerID, status, referenceMonth string, limit, offset int64) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (r *captureRepo) UpdateStatus(ctx context.Context, tenantID, id string, status transfer.Status) error {
	return nil
}
func (r *captureRepo) Search(ctx context.Context, tenantID string, filter transfer.SearchFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (r *captureRepo) ListByOwnerLeadIDs(ctx context.Context, tenantID string, ownerLeadIDs []string, filter transfer.PortalListFilter) ([]*transfer.OwnerTransfer, int64, error) {
	return nil, 0, nil
}
func (r *captureRepo) GetByContractMonth(ctx context.Context, tenantID, contractID, referenceMonth string) (*transfer.OwnerTransfer, error) {
	for _, t := range r.store {
		if t.TenantID == tenantID && t.ContractID == contractID && t.ReferenceMonth == referenceMonth {
			return t, nil
		}
	}
	return nil, nil
}

func TestTransferService_Process_PublishesEvent(t *testing.T) {
	ctx := context.Background()
	owner := transfer.New("contract-1", "lead-owner-1", "prop-1", "tenant-A", "2026-05",
		1000.0, 10.0, 0, 0, nil, "")
	// Marca como Approved (Process exige passar pelo Approve antes).
	if err := owner.Approve("admin-x", "Admin User"); err != nil {
		t.Fatalf("setup: approve failed: %v", err)
	}
	repo := newCaptureRepo(owner)
	bus := &captureBus{}
	svc := NewTransferService(repo).WithEventBus(bus)

	if err := svc.Process(ctx, "tenant-A", owner.ID, "admin-y", "Other Admin"); err != nil {
		t.Fatalf("expected Process to succeed, got %v", err)
	}

	pubs := bus.get()
	if len(pubs) != 1 {
		t.Fatalf("expected exactly 1 published event, got %d", len(pubs))
	}
	evt, ok := pubs[0].(TransferProcessedEvent)
	if !ok {
		t.Fatalf("expected TransferProcessedEvent, got %T", pubs[0])
	}
	if evt.Name() != "transfer.processed" {
		t.Errorf("Name() = %q, want %q", evt.Name(), "transfer.processed")
	}
	if evt.TransferID != owner.ID {
		t.Errorf("TransferID mismatch: got %q, want %q", evt.TransferID, owner.ID)
	}
	if evt.TenantID != "tenant-A" {
		t.Errorf("TenantID mismatch: got %q", evt.TenantID)
	}
	if evt.OwnerLeadID != "lead-owner-1" {
		t.Errorf("OwnerLeadID mismatch: got %q", evt.OwnerLeadID)
	}
	if evt.NetAmount <= 0 {
		t.Errorf("NetAmount should be positive after process, got %f", evt.NetAmount)
	}
	if evt.ProcessedAt.IsZero() {
		t.Error("ProcessedAt should be populated")
	}
}

func TestTransferService_Process_NoBus_NoError(t *testing.T) {
	ctx := context.Background()
	owner := transfer.New("contract-2", "lead-owner-2", "prop-2", "tenant-A", "2026-05",
		500.0, 10.0, 0, 0, nil, "")
	_ = owner.Approve("admin", "Admin")
	repo := newCaptureRepo(owner)
	// Service criado SEM event bus — Process não deve falhar nem publicar.
	svc := NewTransferService(repo)

	if err := svc.Process(ctx, "tenant-A", owner.ID, "admin", "Admin"); err != nil {
		t.Fatalf("Process without bus should still succeed, got %v", err)
	}
}

func TestTransferService_Process_NotFound(t *testing.T) {
	ctx := context.Background()
	bus := &captureBus{}
	svc := NewTransferService(newCaptureRepo()).WithEventBus(bus)

	if err := svc.Process(ctx, "tenant-A", "missing-id", "admin", "Admin"); err == nil {
		t.Fatal("expected error for missing transfer, got nil")
	}
	if len(bus.get()) != 0 {
		t.Errorf("no event should be published when transfer not found")
	}
}
