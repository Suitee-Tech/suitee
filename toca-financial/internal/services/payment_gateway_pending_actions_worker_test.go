package services

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	gc "github.com/oginoino/toca/toca-financial/internal/domain/gatewayconfig"
	"github.com/oginoino/toca/toca-financial/internal/providers"
	"github.com/oginoino/toca/toca-financial/internal/repositories"
)

type fakePendingActionsStore struct {
	promoted       int64
	actions        []repositories.PendingGatewayAction
	completed      []string
	notSupported   []string
	retried        []string
	failedPerm     []string
	lastErrByID    map[string]string
	lastWorkerByID map[string]string
}

func (f *fakePendingActionsStore) PromoteStuckLeases(ctx context.Context, now time.Time) (int64, error) {
	return f.promoted, nil
}
func (f *fakePendingActionsStore) ClaimDue(ctx context.Context, workerID string, limit int, lease time.Duration, now time.Time) ([]repositories.PendingGatewayAction, error) {
	out := f.actions
	f.actions = nil
	return out, nil
}
func (f *fakePendingActionsStore) MarkCompleted(ctx context.Context, tenantID, id string, now time.Time) error {
	return f.MarkCompletedFenced(ctx, tenantID, id, "", now)
}
func (f *fakePendingActionsStore) MarkCompletedFenced(ctx context.Context, tenantID, id, workerID string, now time.Time) error {
	f.completed = append(f.completed, id)
	f.lastWorkerByID[id] = workerID
	return nil
}
func (f *fakePendingActionsStore) MarkNotSupportedFenced(ctx context.Context, tenantID, id, workerID, note string, now time.Time) error {
	f.notSupported = append(f.notSupported, id)
	f.lastWorkerByID[id] = workerID
	return nil
}
func (f *fakePendingActionsStore) MarkRetry(ctx context.Context, tenantID, id, lastErr string, nextRetryAt time.Time) error {
	return f.MarkRetryFenced(ctx, tenantID, id, "", lastErr, nextRetryAt)
}
func (f *fakePendingActionsStore) MarkRetryFenced(ctx context.Context, tenantID, id, workerID, lastErr string, nextRetryAt time.Time) error {
	f.retried = append(f.retried, id)
	f.lastErrByID[id] = lastErr
	f.lastWorkerByID[id] = workerID
	return nil
}
func (f *fakePendingActionsStore) MarkFailedPermanent(ctx context.Context, tenantID, id, lastErr string) error {
	return f.MarkFailedPermanentFenced(ctx, tenantID, id, "", lastErr)
}
func (f *fakePendingActionsStore) MarkFailedPermanentFenced(ctx context.Context, tenantID, id, workerID, lastErr string) error {
	f.failedPerm = append(f.failedPerm, id)
	f.lastErrByID[id] = lastErr
	f.lastWorkerByID[id] = workerID
	return nil
}

type fakeCancelGW struct {
	err error
}

func (g *fakeCancelGW) ProviderName() string { return "fake" }
func (g *fakeCancelGW) CreatePaymentLink(ctx context.Context, in providers.PaymentLinkInput) (*providers.PaymentLink, error) {
	return nil, nil
}
func (g *fakeCancelGW) ParseWebhookEvent(body []byte) (*providers.GatewayWebhookEvent, error) {
	return nil, nil
}
func (g *fakeCancelGW) VerifyWebhookSignature(header http.Header, body []byte) error {
	return nil
}
func (g *fakeCancelGW) CancelPaymentLink(ctx context.Context, externalID string) error {
	return g.err
}

type fakeNoCancelGW struct{}

func (g *fakeNoCancelGW) ProviderName() string { return "nocancel" }
func (g *fakeNoCancelGW) CreatePaymentLink(ctx context.Context, in providers.PaymentLinkInput) (*providers.PaymentLink, error) {
	return nil, nil
}
func (g *fakeNoCancelGW) ParseWebhookEvent(body []byte) (*providers.GatewayWebhookEvent, error) {
	return nil, nil
}
func (g *fakeNoCancelGW) VerifyWebhookSignature(header http.Header, body []byte) error {
	return nil
}

type fakeResolverSource struct {
	entries map[string]*providers.ResolvedGateway
}

func (s *fakeResolverSource) LoadDefault(ctx context.Context, tenantID, environment string) (*providers.ResolvedGateway, error) {
	return nil, gc.ErrNotFound
}
func (s *fakeResolverSource) LoadByID(ctx context.Context, tenantID, configID string) (*providers.ResolvedGateway, error) {
	if e, ok := s.entries[configID]; ok {
		return e, nil
	}
	return nil, gc.ErrNotFound
}
func (s *fakeResolverSource) LoadByWebhookKeyHash(ctx context.Context, keyHash string) (*providers.ResolvedGateway, error) {
	return nil, gc.ErrNotFound
}

func TestPendingActionsWorker_FencedTransitionsAndIdempotency(t *testing.T) {
	src := &fakeResolverSource{
		entries: map[string]*providers.ResolvedGateway{
			"cfg-ok":       {ConfigID: "cfg-ok", TenantID: "t1", Environment: string(gc.EnvSandbox), Gateway: &fakeCancelGW{err: nil}},
			"cfg-404":      {ConfigID: "cfg-404", TenantID: "t1", Environment: string(gc.EnvSandbox), Gateway: &fakeCancelGW{err: errors.New("asaas cancel HTTP 404: deleted")}},
			"cfg-nocancel": {ConfigID: "cfg-nocancel", TenantID: "t1", Environment: string(gc.EnvSandbox), Gateway: &fakeNoCancelGW{}},
			"cfg-fail":     {ConfigID: "cfg-fail", TenantID: "t1", Environment: string(gc.EnvSandbox), Gateway: &fakeCancelGW{err: errors.New("customer not found id=404123")}},
		},
	}
	resolver := providers.NewGatewayResolver(src, providers.ResolverOptions{})
	store := &fakePendingActionsStore{
		promoted: 1,
		actions: []repositories.PendingGatewayAction{
			{ID: "a1", TenantID: "t1", GatewayConfigID: "cfg-ok", ChargeID: "c1", ExternalID: "e1", Attempts: 1, MaxAttempts: 5},
			{ID: "a2", TenantID: "t1", GatewayConfigID: "cfg-404", ChargeID: "c2", ExternalID: "e2", Attempts: 1, MaxAttempts: 5},
			{ID: "a3", TenantID: "t1", GatewayConfigID: "cfg-nocancel", ChargeID: "c3", ExternalID: "e3", Attempts: 1, MaxAttempts: 5},
			{ID: "a4", TenantID: "t1", GatewayConfigID: "cfg-fail", ChargeID: "c4", ExternalID: "e4", Attempts: 1, MaxAttempts: 5},
			{ID: "a5", TenantID: "t1", GatewayConfigID: "cfg-fail", ChargeID: "c5", ExternalID: "e5", Attempts: 5, MaxAttempts: 5},
		},
		lastErrByID:    map[string]string{},
		lastWorkerByID: map[string]string{},
	}

	w := NewPaymentGatewayPendingActionsWorker(store, resolver, "worker-xyz")
	if got := w.ProcessOnce(context.Background(), 10); got != 5 {
		t.Fatalf("expected 5 processed, got %d", got)
	}
	if len(store.completed) != 2 || store.completed[0] != "a1" || store.completed[1] != "a2" {
		t.Fatalf("expected a1,a2 completed, got %v", store.completed)
	}
	if len(store.notSupported) != 1 || store.notSupported[0] != "a3" {
		t.Fatalf("expected a3 not_supported, got %v", store.notSupported)
	}
	// a4 MUST retry because "customer not found id=404123" is NOT HTTP 404!
	if len(store.retried) != 1 || store.retried[0] != "a4" {
		t.Fatalf("expected a4 retried, got %v", store.retried)
	}
	if len(store.failedPerm) != 1 || store.failedPerm[0] != "a5" {
		t.Fatalf("expected a5 failed_permanent, got %v", store.failedPerm)
	}
	for _, id := range []string{"a1", "a2", "a3", "a4", "a5"} {
		if store.lastWorkerByID[id] != "worker-xyz" {
			t.Fatalf("expected fenced worker-xyz for %s, got %q", id, store.lastWorkerByID[id])
		}
	}
}

func TestIsIdempotentCancelError(t *testing.T) {
	cases := []struct {
		err  error
		want bool
	}{
		{errors.New("asaas cancel HTTP 404: payment missing"), true},
		{errors.New("stripe expire HTTP 404: session missing"), true},
		{errors.New("HTTP 410 Gone"), true},
		{errors.New("link already cancelled remotely"), false},
		{errors.New("already expired"), false},
		{errors.New("customer not found"), false},
		{errors.New("trace_id=9940499 gateway timeout"), false},
	}
	for _, tc := range cases {
		if got := isIdempotentCancelError(tc.err); got != tc.want {
			t.Errorf("isIdempotentCancelError(%q) = %v, want %v", tc.err, got, tc.want)
		}
	}
}
