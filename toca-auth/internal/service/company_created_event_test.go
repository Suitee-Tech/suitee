package service

import (
	"context"
	"testing"

	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/user"
	pkgctx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
)

type captureCompanyEventBus struct {
	events   []events.Event
	tenantID string
}

func (b *captureCompanyEventBus) Publish(_ context.Context, _ events.Event) error { return nil }
func (b *captureCompanyEventBus) PublishReliable(ctx context.Context, event events.Event) error {
	b.tenantID, _ = pkgctx.GetTenantID(ctx)
	b.events = append(b.events, event)
	return nil
}
func (b *captureCompanyEventBus) Subscribe(string, events.EventHandler) error          { return nil }
func (b *captureCompanyEventBus) SubscribeWithQueue(string, string, events.EventHandler) error {
	return nil
}

func TestCreateCompany_EmitsCompanyCreatedEvent(t *testing.T) {
	owner := &account.Account{
		ID:   "owner-1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			ID:        "owner-1",
			FirstName: "Cesar",
			LastName:  "Perez",
			Email:     "cesar@example.com",
			Phone:     "11999999999",
		},
	}
	repo := &fakeAccountRepo{byID: map[string]*account.Account{"owner-1": owner}}
	bus := &captureCompanyEventBus{}
	svc := NewCompanyService(repo, nil, nil, nil).WithEventBus(bus)

	created, err := svc.CreateCompany(context.Background(), "owner-1", &auth.CreateCompanyRequest{
		Name:  "Imobiliária Teste",
		TaxID: "54433341000180",
		Email: "contato@example.com",
	})
	if err != nil {
		t.Fatalf("CreateCompany failed: %v", err)
	}
	if len(bus.events) != 1 {
		t.Fatalf("expected 1 emitted event, got %d", len(bus.events))
	}
	if bus.events[0].Name() != "company.created" {
		t.Fatalf("unexpected event name: %s", bus.events[0].Name())
	}
	if bus.tenantID != created.ID {
		t.Fatalf("expected event tenant_id=%s, got %s", created.ID, bus.tenantID)
	}
	payload, ok := bus.events[0].Payload().(contracts.CompanyCreatedEventPayload)
	if !ok {
		t.Fatalf("unexpected payload type: %T", bus.events[0].Payload())
	}
	if payload.CompanyID != created.ID || payload.OwnerID != "owner-1" || payload.OwnerName != "Cesar Perez" || payload.OwnerEmail != "cesar@example.com" {
		t.Fatalf("unexpected company.created payload: %+v", payload)
	}
}
