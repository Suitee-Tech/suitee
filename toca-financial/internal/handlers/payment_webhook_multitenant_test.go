package handlers

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/pkg/events/contracts"
	chargedomain "github.com/oginoino/toca/toca-financial/internal/domain/charge"
	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	repository "github.com/oginoino/toca/toca-financial/internal/repositories"
	service "github.com/oginoino/toca/toca-financial/internal/services"
)

type fakeResolverSource struct {
	mu      sync.RWMutex
	byWHKey map[string]*providers.ResolvedGateway
}

func (f *fakeResolverSource) LoadDefault(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return nil, nil
}
func (f *fakeResolverSource) LoadByID(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return nil, nil
}
func (f *fakeResolverSource) LoadByWebhookKeyHash(_ context.Context, h string) (*providers.ResolvedGateway, error) {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return f.byWHKey[h], nil
}

type fakeWebhookEventStore struct {
	mu       sync.Mutex
	claimed  map[string]bool
	records  []*repository.PaymentWebhookEvent
	statuses map[string]string
	touched  []string
}

func newFakeWebhookEventStore() *fakeWebhookEventStore {
	return &fakeWebhookEventStore{
		claimed:  make(map[string]bool),
		statuses: make(map[string]string),
	}
}

func (s *fakeWebhookEventStore) Claim(_ context.Context, evt *repository.PaymentWebhookEvent) (string, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := evt.TenantID + "|" + evt.Provider + "|" + evt.Environment + "|" + evt.ExternalID + "|" + evt.EventType
	if s.claimed[key] {
		cp := *evt
		cp.Status = "duplicate"
		s.records = append(s.records, &cp)
		return "", true, nil
	}
	s.claimed[key] = true
	cp := *evt
	cp.ID = "pwe-" + key
	s.records = append(s.records, &cp)
	return cp.ID, false, nil
}

func (s *fakeWebhookEventStore) RecordEvent(_ context.Context, evt *repository.PaymentWebhookEvent) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := *evt
	s.records = append(s.records, &cp)
	return nil
}

func (s *fakeWebhookEventStore) UpdateStatus(_ context.Context, _, id, status string, _ int, _, _ string, _ *time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.statuses[id] = status
	return nil
}

func (s *fakeWebhookEventStore) TouchGatewayWebhookStatus(_ context.Context, _, gwID, status string, _ time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.touched = append(s.touched, gwID+":"+status)
	return nil
}

type capturingEventBus struct {
	mu     sync.Mutex
	events []events.Event
}

func (b *capturingEventBus) Publish(_ context.Context, e events.Event) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.events = append(b.events, e)
	return nil
}
func (b *capturingEventBus) PublishReliable(ctx context.Context, e events.Event) error {
	return b.Publish(ctx, e)
}
func (b *capturingEventBus) Subscribe(string, events.EventHandler) error { return nil }
func (b *capturingEventBus) SubscribeWithQueue(string, string, events.EventHandler) error {
	return nil
}
func (b *capturingEventBus) Close() error { return nil }

type countingWebhookRepo struct {
	webhookMockRepo
	updates atomic.Int64
	mu      sync.Mutex
}

func (r *countingWebhookRepo) GetByID(ctx context.Context, tenantID, id string) (*chargedomain.Charge, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.webhookMockRepo.GetByID(ctx, tenantID, id)
}

func (r *countingWebhookRepo) Update(ctx context.Context, c *chargedomain.Charge) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.updates.Add(1)
	return r.webhookMockRepo.Update(ctx, c)
}

func (r *countingWebhookRepo) GetTenantByChargeID(_ context.Context, id string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.charges[id]
	if !ok {
		return "", chargedomain.ErrNotFound
	}
	return c.TenantID, nil
}

func TestAllowedIP_UnmapsIPv4MappedIPv6(t *testing.T) {
	if !allowedIP("::ffff:203.0.113.10", []string{"203.0.113.0/24"}) {
		t.Fatal("expected ::ffff:203.0.113.10 to match 203.0.113.0/24")
	}
	if !allowedIP("::ffff:203.0.113.10", []string{"203.0.113.10"}) {
		t.Fatal("expected ::ffff:203.0.113.10 to match exact 203.0.113.10")
	}
	if allowedIP("::ffff:198.51.100.1", []string{"203.0.113.0/24"}) {
		t.Fatal("unexpected match for non-allowlisted IPv4-mapped IPv6")
	}
}

func TestPaymentWebhookHandler_MultiTenant_IsolationAndConcurrency(t *testing.T) {
	gin.SetMode(gin.TestMode)
	const (
		rawKeyA = "whk_tenant_a_key_0001"
		rawKeyB = "whk_tenant_b_sbx_0001"
	)

	chLive, _ := chargedomain.New("c-1", "t-1", "o-1", "p-1", "tenant-a", chargedomain.TypeRent, "Aluguel", "2026-12", 1000, time.Now().Add(24*time.Hour))
	chLive.ID = "11111111-1111-1111-1111-111111111111"
	chLive.IsSandbox = false

	chOther, _ := chargedomain.New("c-2", "t-2", "o-2", "p-2", "tenant-b", chargedomain.TypeRent, "Aluguel B", "2026-12", 1000, time.Now().Add(24*time.Hour))
	chOther.ID = "22222222-2222-2222-2222-222222222222"
	chOther.IsSandbox = true

	repo := &countingWebhookRepo{
		webhookMockRepo: webhookMockRepo{
			mockChargeRepo: mockChargeRepo{
				charges: map[string]*chargedomain.Charge{
					chLive.ID:  chLive,
					chOther.ID: chOther,
				},
			},
		},
	}
	svc := service.NewChargeService(repo, nil)
	store := newFakeWebhookEventStore()
	bus := &capturingEventBus{}

	src := &fakeResolverSource{
		byWHKey: map[string]*providers.ResolvedGateway{
			gc.HashWebhookKey(rawKeyA): {
				ConfigID:    "gw-a-prod",
				TenantID:    "tenant-a",
				Provider:    "asaas",
				Environment: "production",
				Status:      "active",
				Revision:    1,
				Gateway: &mockGateway{
					providerName: "asaas",
					parseResult: &providers.GatewayWebhookEvent{
						EventType:   providers.GatewayEventPaymentConfirmed,
						ChargeID:    chLive.ID,
						ExternalID:  "pay_conc_1",
						AmountCents: 1000,
						PaidAt:      time.Now().UTC(),
						Provider:    "asaas",
					},
				},
			},
			gc.HashWebhookKey(rawKeyB): {
				ConfigID:    "gw-b-sbx",
				TenantID:    "tenant-b",
				Provider:    "sandbox",
				Environment: "sandbox",
				Status:      "active",
				Revision:    1,
				Gateway: &mockGateway{
					providerName: "sandbox",
					parseResult: &providers.GatewayWebhookEvent{
						EventType:   providers.GatewayEventPaymentConfirmed,
						ChargeID:    chLive.ID, // cross-tenant target
						ExternalID:  "pay_cross_1",
						AmountCents: 1000,
						PaidAt:      time.Now().UTC(),
						Provider:    "sandbox",
					},
				},
			},
		},
	}
	resolver := providers.NewGatewayResolver(src, providers.ResolverOptions{})
	h := NewPaymentWebhookHandler(nil, svc, nil).WithMultiTenant(resolver, store, bus, nil)
	r := gin.New()
	r.POST("/webhooks/payment/:webhook_key", h.Handle)

	// 1. Unknown webhook key -> uniform 404
	wUnknown := httptest.NewRecorder()
	r.ServeHTTP(wUnknown, httptest.NewRequest(http.MethodPost, "/webhooks/payment/whk_does_not_exist", bytes.NewReader([]byte(`{}`))))
	if wUnknown.Code != http.StatusNotFound {
		t.Fatalf("unknown key expected 404, got %d", wUnknown.Code)
	}

	// 2. Cross-tenant charge_id -> uniform 404 + tenant_mismatch recorded
	wCross := httptest.NewRecorder()
	r.ServeHTTP(wCross, httptest.NewRequest(http.MethodPost, "/webhooks/payment/"+rawKeyB, bytes.NewReader([]byte(`{}`))))
	if wCross.Code != http.StatusNotFound {
		t.Fatalf("cross-tenant charge expected 404, got %d (%s)", wCross.Code, wCross.Body.String())
	}

	// 3. Environment mismatch (sandbox gateway targeting live charge of same tenant) -> 422
	src.byWHKey[gc.HashWebhookKey("whk_env_mismatch")] = &providers.ResolvedGateway{
		ConfigID:    "gw-a-sbx",
		TenantID:    "tenant-a",
		Provider:    "sandbox",
		Environment: "sandbox",
		Status:      "active",
		Revision:    1,
		Gateway: &mockGateway{
			providerName: "sandbox",
			parseResult: &providers.GatewayWebhookEvent{
				EventType:   providers.GatewayEventPaymentConfirmed,
				ChargeID:    chLive.ID,
				ExternalID:  "pay_sbx_mismatch",
				AmountCents: 1000,
				PaidAt:      time.Now().UTC(),
				Provider:    "sandbox",
			},
		},
	}
	wMismatch := httptest.NewRecorder()
	r.ServeHTTP(wMismatch, httptest.NewRequest(http.MethodPost, "/webhooks/payment/whk_env_mismatch", bytes.NewReader([]byte(`{}`))))
	if wMismatch.Code != http.StatusUnprocessableEntity {
		t.Fatalf("environment mismatch expected 422, got %d (%s)", wMismatch.Code, wMismatch.Body.String())
	}
	if chLive.Status != chargedomain.StatusPending {
		t.Fatalf("environment mismatch must not mutate charge, got status=%s", chLive.Status)
	}

	// 4. 20 concurrent duplicate deliveries -> single charge update, all 200
	var wg sync.WaitGroup
	var okCount atomic.Int64
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/webhooks/payment/"+rawKeyA, bytes.NewReader([]byte(`{}`))))
			if w.Code == http.StatusOK {
				okCount.Add(1)
			}
		}()
	}
	wg.Wait()
	if okCount.Load() != 20 {
		t.Fatalf("expected all 20 deliveries to return 200, got %d", okCount.Load())
	}
	if repo.updates.Load() != 1 {
		t.Fatalf("expected charge to be updated exactly once under 20x concurrency, got %d", repo.updates.Load())
	}

	// 5. Failed & refunded events emit domain events
	src.byWHKey[gc.HashWebhookKey("whk_refund")] = &providers.ResolvedGateway{
		ConfigID:    "gw-a-prod",
		TenantID:    "tenant-a",
		Provider:    "asaas",
		Environment: "production",
		Status:      "active",
		Revision:    1,
		Gateway: &mockGateway{
			providerName: "asaas",
			parseResult: &providers.GatewayWebhookEvent{
				EventType:   providers.GatewayEventPaymentRefunded,
				ChargeID:    chLive.ID,
				ExternalID:  "pay_ref_1",
				AmountCents: 1000,
				Provider:    "asaas",
			},
		},
	}
	wRef := httptest.NewRecorder()
	r.ServeHTTP(wRef, httptest.NewRequest(http.MethodPost, "/webhooks/payment/whk_refund", bytes.NewReader([]byte(`{}`))))
	if wRef.Code != http.StatusAccepted {
		t.Fatalf("refund expected 202, got %d", wRef.Code)
	}
	sawRefund := false
	for _, ev := range bus.events {
		if _, ok := ev.(contracts.PaymentRefundedReviewRequiredEvent); ok {
			sawRefund = true
		}
	}
	if !sawRefund {
		t.Fatal("expected PaymentRefundedReviewRequiredEvent to be published")
	}
}

func TestPaymentWebhookHandler_MercadoPago_RequestVerifierAndEnricher(t *testing.T) {
	gin.SetMode(gin.TestMode)
	mpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/payments/777888" {
			_, _ = w.Write([]byte(`{
				"id":777888,
				"external_reference":"33333333-3333-3333-3333-333333333333",
				"status":"approved",
				"transaction_amount":200.00,
				"payment_type_id":"pix",
				"fee_details":[{"amount":1.50,"fee_payer":"collector"},{"amount":3.00,"fee_payer":"payer"}]
			}`))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer mpSrv.Close()

	ch, _ := chargedomain.New("c-mp", "t-mp", "o-mp", "p-mp", "tenant-mp", chargedomain.TypeRent, "Aluguel MP", "2026-12", 20000, time.Now().Add(24*time.Hour))
	ch.ID = "33333333-3333-3333-3333-333333333333"
	repo := &countingWebhookRepo{
		webhookMockRepo: webhookMockRepo{
			mockChargeRepo: mockChargeRepo{charges: map[string]*chargedomain.Charge{ch.ID: ch}},
		},
	}
	svc := service.NewChargeService(repo, nil)
	store := newFakeWebhookEventStore()
	mpGW := providers.NewMercadoPagoGateway(providers.GatewayConfig{
		Provider: "mercadopago", Environment: "sandbox", APIKey: "TEST-MP", WebhookSecret: "mp_wh_sec", BaseURL: mpSrv.URL,
	})
	rawKey := "whk_mp_tenant_0001"
	src := &fakeResolverSource{
		byWHKey: map[string]*providers.ResolvedGateway{
			gc.HashWebhookKey(rawKey): {
				ConfigID: "gw-mp-1", TenantID: "tenant-mp", Provider: "mercadopago",
				Environment: "sandbox", Status: "active", Revision: 1, Gateway: mpGW,
			},
		},
	}
	ch.IsSandbox = true
	resolver := providers.NewGatewayResolver(src, providers.ResolverOptions{})
	h := NewPaymentWebhookHandler(nil, svc, nil).WithMultiTenant(resolver, store, nil, nil)
	r := gin.New()
	r.POST("/webhooks/payment/:webhook_key", h.Handle)

	ts := fmt.Sprintf("%d", time.Now().Unix())
	manifest := fmt.Sprintf("id:777888;request-id:req-mp-1;ts:%s;", ts)
	mac := hmac.New(sha256.New, []byte("mp_wh_sec"))
	mac.Write([]byte(manifest))
	sig := hex.EncodeToString(mac.Sum(nil))

	body := []byte(`{"id":555,"type":"payment","data":{"id":"777888"}}`)
	req := httptest.NewRequest(http.MethodPost, "/webhooks/payment/"+rawKey+"?data.id=777888", bytes.NewReader(body))
	req.Header.Set("x-signature", fmt.Sprintf("ts=%s,v1=%s", ts, sig))
	req.Header.Set("x-request-id", "req-mp-1")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", w.Code, w.Body.String())
	}
	if len(store.records) != 1 || store.records[0].GatewayFeeCents == nil || *store.records[0].GatewayFeeCents != 150 {
		t.Fatalf("expected persisted collector-only fee=150¢, got %+v", store.records)
	}
	if store.records[0].ExternalEventID != "555" || store.records[0].PaymentMethodUsed != "PIX" {
		t.Fatalf("expected evtID=555 & method=PIX, got %+v", store.records[0])
	}
}
