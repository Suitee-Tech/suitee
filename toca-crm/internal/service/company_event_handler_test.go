package service

import (
	"context"
	"testing"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
)

type fakeBrokerBootstrapRepo struct {
	brokers map[string]*broker.Broker
	calls   int
}

func (r *fakeBrokerBootstrapRepo) CreateIfMissingService(_ context.Context, b *broker.Broker) (bool, error) {
	r.calls++
	key := b.TenantID + ":" + b.ID
	if _, exists := r.brokers[key]; exists {
		return false, nil
	}
	copyBroker := *b
	r.brokers[key] = &copyBroker
	return true, nil
}

func TestCompanyCreatedBrokerHandler_IdempotentAndFallbacks(t *testing.T) {
	repo := &fakeBrokerBootstrapRepo{brokers: map[string]*broker.Broker{}}
	handler := NewCompanyCreatedBrokerHandler(repo)

	evt := contracts.CompanyCreatedEvent{
		Data: contracts.CompanyCreatedEventPayload{
			CompanyID:  "comp-1",
			OwnerID:    "owner-1",
			OwnerName:  "Cesar Perez",
			OwnerEmail: "cesar@example.com",
			OwnerPhone: "11999999999",
		},
	}

	if err := handler(context.Background(), evt); err != nil {
		t.Fatalf("first call failed: %v", err)
	}
	if err := handler(context.Background(), evt); err != nil {
		t.Fatalf("second (idempotent) call failed: %v", err)
	}

	got := repo.brokers["comp-1:owner-1"]
	if got == nil || got.Name != "Cesar Perez" || got.Role != "admin" || !got.Active || got.Phone != "11999999999" {
		t.Fatalf("unexpected broker provisioned: %+v", got)
	}

	// Fallback to email when OwnerName is empty.
	evtNoName := contracts.CompanyCreatedEvent{
		Data: contracts.CompanyCreatedEventPayload{
			CompanyID:  "comp-2",
			OwnerID:    "owner-2",
			OwnerEmail: "dona@example.com",
		},
	}
	if err := handler(context.Background(), evtNoName); err != nil {
		t.Fatalf("fallback call failed: %v", err)
	}
	if got := repo.brokers["comp-2:owner-2"]; got == nil || got.Name != "dona@example.com" {
		t.Fatalf("expected email fallback name, got %+v", got)
	}

	// Missing identifiers are marked permanent so RabbitMQ does not retry them.
	err := handler(context.Background(), contracts.CompanyCreatedEvent{
		Data: contracts.CompanyCreatedEventPayload{CompanyID: "comp-3"},
	})
	if err == nil || !events.IsPermanent(err) {
		t.Fatalf("expected permanent error for missing owner_id, got %v", err)
	}
}
