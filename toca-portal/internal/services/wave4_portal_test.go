package services

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	pkgevents "github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
)

type portalReliableEventBus struct {
	publishCalls         atomic.Int32
	publishReliableCalls atomic.Int32
}

func (b *portalReliableEventBus) Publish(context.Context, pkgevents.Event) error {
	b.publishCalls.Add(1)
	return nil
}

func (b *portalReliableEventBus) PublishReliable(context.Context, pkgevents.Event) error {
	b.publishReliableCalls.Add(1)
	return nil
}

func (b *portalReliableEventBus) Subscribe(string, pkgevents.EventHandler) error { return nil }
func (b *portalReliableEventBus) SubscribeWithQueue(string, string, pkgevents.EventHandler) error {
	return nil
}

type portalFailOnLookupIntegRepo struct {
	contractIntegrationRepo
	lookupCalls atomic.Int32
}

func (r *portalFailOnLookupIntegRepo) GetByIDAnyTenant(ctx context.Context, id string) (*integration.PortalIntegration, error) {
	r.lookupCalls.Add(1)
	return r.contractIntegrationRepo.GetByIDAnyTenant(ctx, id)
}

func TestWave4WebhookService_UsesOutboxAndPropagates409ConflictWithoutID(t *testing.T) {
	integ := &integration.PortalIntegration{
		ID:            "integ-outbox",
		TenantID:      "tenant-1",
		Portal:        integration.PortalZAP,
		Status:        integration.IntegrationActive,
		WebhookSecret: "secret-123",
	}
	t.Run("uses PublishReliable instead of direct Publish for portal.lead_received", func(t *testing.T) {
		crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"data":{"id":"crm-99"}}`))
		}))
		defer crmSrv.Close()

		bus := &portalReliableEventBus{}
		svc := NewWebhookService(&contractLeadRepo{}, &contractIntegrationRepo{row: integ}, bus, crmSrv.URL, "k")
		body := []byte(`{"name":"Maria","email":"maria@ex.com","phone":"11999999999"}`)
		got, err := svc.ProcessWebhook(context.Background(), integ.ID, body, "sha256="+p0HMAC(body, "secret-123"))
		if err != nil {
			t.Fatalf("ProcessWebhook: %v", err)
		}
		if got.CRMLeadID != "crm-99" {
			t.Fatalf("CRMLeadID = %q, want crm-99", got.CRMLeadID)
		}
		if bus.publishReliableCalls.Load() != 1 || bus.publishCalls.Load() != 0 {
			t.Fatalf("expected PublishReliable=1 Publish=0, got reliable=%d publish=%d",
				bus.publishReliableCalls.Load(), bus.publishCalls.Load())
		}
	})

	t.Run("409 conflict without existing lead id propagates error instead of empty lead id", func(t *testing.T) {
		crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"error":"duplicate without id"}`))
		}))
		defer crmSrv.Close()

		svc := NewWebhookService(&contractLeadRepo{}, &contractIntegrationRepo{row: integ}, nil, crmSrv.URL, "k")
		body := []byte(`{"name":"Maria","email":"maria@ex.com","phone":"11999999999"}`)
		_, err := svc.ProcessWebhook(context.Background(), integ.ID, body, "sha256="+p0HMAC(body, "secret-123"))
		if !errors.Is(err, ErrCRMUpstreamFailed) {
			t.Fatalf("expected ErrCRMUpstreamFailed on empty 409 conflict, got %v", err)
		}
	})

	t.Run("409 conflict with existing data.id reuses id cleanly", func(t *testing.T) {
		crmSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusConflict)
			_, _ = w.Write([]byte(`{"data":{"id":"crm-existing-1"}}`))
		}))
		defer crmSrv.Close()

		svc := NewWebhookService(&contractLeadRepo{}, &contractIntegrationRepo{row: integ}, &portalReliableEventBus{}, crmSrv.URL, "k")
		body := []byte(`{"name":"Maria","email":"maria@ex.com","phone":"11999999999"}`)
		got, err := svc.ProcessWebhook(context.Background(), integ.ID, body, "sha256="+p0HMAC(body, "secret-123"))
		if err != nil {
			t.Fatalf("expected reused 409 id to succeed: %v", err)
		}
		if got.CRMLeadID != "crm-existing-1" {
			t.Fatalf("CRMLeadID = %q, want crm-existing-1", got.CRMLeadID)
		}
	})

	t.Run("invalid integrationID skips DB lookup", func(t *testing.T) {
		repo := &portalFailOnLookupIntegRepo{}
		svc := NewWebhookService(&contractLeadRepo{}, repo, nil, "", "k")
		_, err := svc.ProcessWebhook(context.Background(), "   ", []byte(`{}`), "sha256=abc")
		if !errors.Is(err, integration.ErrNotFound) {
			t.Fatalf("expected integration.ErrNotFound, got %v", err)
		}
		if repo.lookupCalls.Load() != 0 {
			t.Fatalf("expected 0 DB lookups for blank integrationID, got %d", repo.lookupCalls.Load())
		}
	})
}
