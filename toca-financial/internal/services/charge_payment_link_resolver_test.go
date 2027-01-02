package services

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"github.com/oginoino/toca/toca-financial/internal/providers"
)

type stubResolverSource struct {
	def *providers.ResolvedGateway
	err error
}

func (s stubResolverSource) LoadDefault(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return s.def, s.err
}
func (s stubResolverSource) LoadByID(context.Context, string, string) (*providers.ResolvedGateway, error) {
	return s.def, s.err
}
func (s stubResolverSource) LoadByWebhookKeyHash(context.Context, string) (*providers.ResolvedGateway, error) {
	return nil, nil
}

type recordingPendingActions struct {
	enqueued []string
}

func (r *recordingPendingActions) EnqueueCancelPaymentLink(_ context.Context, tenantID, gwID, chargeID, extID string) error {
	r.enqueued = append(r.enqueued, tenantID+"|"+gwID+"|"+chargeID+"|"+extID)
	return nil
}

type resolverTestChargeRepo struct {
	mockChargeRepo
	byID map[string]*charge.Charge
}

func (r *resolverTestChargeRepo) Create(_ context.Context, c *charge.Charge) error {
	r.byID[c.ID] = c
	return nil
}

func (r *resolverTestChargeRepo) GetByID(_ context.Context, _, id string) (*charge.Charge, error) {
	c, ok := r.byID[id]
	if !ok {
		return nil, charge.ErrNotFound
	}
	cp := *c
	return &cp, nil
}

func (r *resolverTestChargeRepo) Update(_ context.Context, c *charge.Charge) error {
	cp := *c
	r.byID[c.ID] = &cp
	return nil
}

func TestChargeService_GeneratePaymentLink_DynamicResolver_AndCancelEnqueue(t *testing.T) {
	ctx := context.Background()
	ch, _ := charge.New("c-1", "p-1", "o-1", "prop-1", "tenant-1", charge.TypeRent, "Aluguel", "2026-12", 1500.00, time.Now().Add(48*time.Hour))
	ch.ID = "chg-dyn-1"
	ch.IsSandbox = true

	repo := &resolverTestChargeRepo{byID: make(map[string]*charge.Charge)}
	_ = repo.Create(ctx, ch)

	// 1. Fail-closed when no default gateway is configured for tenant.
	emptyResolver := providers.NewGatewayResolver(stubResolverSource{}, providers.ResolverOptions{AllowEnvFallback: false})
	svcNoGW := NewChargeService(repo, nil).WithGatewayResolver(emptyResolver)
	if _, err := svcNoGW.GeneratePaymentLink(ctx, "tenant-1", ch.ID); !errors.Is(err, ErrPaymentProviderNotConfigured) {
		t.Fatalf("expected ErrPaymentProviderNotConfigured, got %v", err)
	}

	// 2. Environment mismatch blocked with ErrGatewayEnvironmentMismatch.
	mismatchResolver := providers.NewGatewayResolver(stubResolverSource{
		def: &providers.ResolvedGateway{
			ConfigID:    "gw-prod",
			TenantID:    "tenant-1",
			Provider:    "asaas",
			Environment: "production",
			Gateway:     providers.NewSandboxGatewayWithConfig(providers.GatewayConfig{Provider: "sandbox", Environment: "sandbox", WebhookSecret: "sec"}),
		},
	}, providers.ResolverOptions{})
	svcMismatch := NewChargeService(repo, nil).WithGatewayResolver(mismatchResolver)
	if _, err := svcMismatch.GeneratePaymentLink(ctx, "tenant-1", ch.ID); !errors.Is(err, ErrGatewayEnvironmentMismatch) {
		t.Fatalf("expected ErrGatewayEnvironmentMismatch, got %v", err)
	}

	// 3. Matching sandbox gateway emits #token= link and persists GatewayConfigID.
	pa := &recordingPendingActions{}
	okResolver := providers.NewGatewayResolver(stubResolverSource{
		def: &providers.ResolvedGateway{
			ConfigID:    "gw-sbx-1",
			TenantID:    "tenant-1",
			Provider:    "sandbox",
			Environment: "sandbox",
			Gateway:     providers.NewSandboxGatewayWithConfig(providers.GatewayConfig{Provider: "sandbox", Environment: "sandbox", WebhookSecret: "sec", SandboxFrontendURL: "https://app.suitee.com.br"}),
		},
	}, providers.ResolverOptions{})
	svcOK := NewChargeService(repo, nil).WithGatewayResolver(okResolver).WithPendingActions(pa)
	link, err := svcOK.GeneratePaymentLink(ctx, "tenant-1", ch.ID)
	if err != nil {
		t.Fatalf("GeneratePaymentLink: %v", err)
	}
	if !strings.Contains(link.URL, "#token=") {
		t.Fatalf("expected #token= fragment link, got %q", link.URL)
	}
	reloaded, _ := repo.GetByID(ctx, "tenant-1", ch.ID)
	if reloaded.GatewayConfigID != "gw-sbx-1" || reloaded.PaymentLinkState != "active" {
		t.Fatalf("expected GatewayConfigID=gw-sbx-1 & active link state, got gw=%q state=%q", reloaded.GatewayConfigID, reloaded.PaymentLinkState)
	}

	// 4. Cancelling the charge durably enqueues cancel_payment_link.
	if _, err := svcOK.Cancel(ctx, "tenant-1", ch.ID, "cancelado pelo operador"); err != nil {
		t.Fatalf("Cancel: %v", err)
	}
	if len(pa.enqueued) != 1 || !strings.Contains(pa.enqueued[0], "gw-sbx-1|chg-dyn-1|"+link.ExternalID) {
		t.Fatalf("expected enqueued cancel_payment_link, got %v", pa.enqueued)
	}
}

func TestChargeService_UpdateAndManualPay_EnqueueArgOrder_AndGuards(t *testing.T) {
	ctx := context.Background()
	ch, _ := charge.New("c-2", "p-2", "o-2", "prop-2", "tenant-1", charge.TypeRent, "Aluguel Real", "2026-12", 2000.00, time.Now().Add(72*time.Hour))
	ch.ID = "chg-real-1"
	ch.IsSandbox = false
	ch.GatewayConfigID = "gw-prod-1"
	ch.PaymentExternalID = "ext-pay-1"
	ch.PaymentURL = "https://pay.example.com/1"
	ch.PaymentLinkState = "active"

	repo := &resolverTestChargeRepo{byID: make(map[string]*charge.Charge)}
	_ = repo.Create(ctx, ch)

	pa := &recordingPendingActions{}
	resolver := providers.NewGatewayResolver(stubResolverSource{
		def: &providers.ResolvedGateway{
			ConfigID:              "gw-prod-1",
			TenantID:              "tenant-1",
			Provider:              "asaas",
			Environment:           "production",
			AutoCancelOnEdit:      true,
			AutoCancelOnManualPay: true,
			Gateway:               providers.NewSandboxGatewayWithConfig(providers.GatewayConfig{Provider: "sandbox", Environment: "production", WebhookSecret: "sec"}),
		},
	}, providers.ResolverOptions{})
	svc := NewChargeService(repo, nil).WithGatewayResolver(resolver).WithPendingActions(pa)

	// 1. Update with changed financial terms must mark stale and enqueue (tenant, gwID, chargeID, extID).
	edited := *ch
	edited.Amount = valueobjects.NewMoney(220000)
	edited.TotalAmount = valueobjects.NewMoney(220000)
	if err := svc.Update(ctx, &edited); err != nil {
		t.Fatalf("Update: %v", err)
	}
	if !edited.StalePaymentLink || edited.PaymentLinkState != "stale" {
		t.Fatalf("expected stale link after financial edit, got stale=%v state=%q", edited.StalePaymentLink, edited.PaymentLinkState)
	}
	if len(pa.enqueued) != 1 || pa.enqueued[0] != "tenant-1|gw-prod-1|chg-real-1|ext-pay-1" {
		t.Fatalf("wrong EnqueueCancelPaymentLink args on Update: %v", pa.enqueued)
	}

	// 2. Partial manual payment MUST mark stale and enqueue cancel for the full-amount link
	// so the tenant cannot pay the full amount again via the old live link.
	pa.enqueued = nil
	partial := *ch
	partial.Status = charge.StatusPartiallyPaid
	svc.EnqueueCancelOnManualPayment(ctx, &partial)
	if len(pa.enqueued) != 1 || pa.enqueued[0] != "tenant-1|gw-prod-1|chg-real-1|ext-pay-1" {
		t.Fatalf("partial payment must enqueue cancel for full-amount link, got %v", pa.enqueued)
	}

	// 3. Full manual payment MUST enqueue with exact argument order (tenant, gwID, chargeID, extID).
	pa.enqueued = nil
	paid := *ch
	paid.Status = charge.StatusPaid
	svc.EnqueueCancelOnManualPayment(ctx, &paid)
	if len(pa.enqueued) != 1 || pa.enqueued[0] != "tenant-1|gw-prod-1|chg-real-1|ext-pay-1" {
		t.Fatalf("wrong EnqueueCancelPaymentLink args on manual pay: %v", pa.enqueued)
	}

	// 4. Cancelled charge MUST block GeneratePaymentLink.
	cancelled := *ch
	cancelled.ID = "chg-cancelled-1"
	cancelled.Status = charge.StatusCancelled
	_ = repo.Create(ctx, &cancelled)
	if _, err := svc.GeneratePaymentLink(ctx, "tenant-1", cancelled.ID); err == nil {
		t.Fatal("expected error generating payment link for cancelled charge")
	}
}

func TestChargeService_GeneratePaymentLink_PartialRemaining_AndBreakerHalfOpen(t *testing.T) {
	ctx := context.Background()
	ch, _ := charge.New("c-3", "p-3", "o-3", "prop-3", "tenant-1", charge.TypeRent, "Aluguel Parcial", "2026-12", 2500.00, time.Now().Add(72*time.Hour))
	ch.ID = "chg-part-1"
	ch.IsSandbox = true
	ch.Status = charge.StatusPartiallyPaid
	paid := valueobjects.NewMoney(100000)
	ch.PaidAmount = &paid

	repo := &resolverTestChargeRepo{byID: make(map[string]*charge.Charge)}
	_ = repo.Create(ctx, ch)

	resolver := providers.NewGatewayResolver(stubResolverSource{
		def: &providers.ResolvedGateway{
			ConfigID:    "gw-sbx-2",
			TenantID:    "tenant-1",
			Provider:    "sandbox",
			Environment: "sandbox",
			Gateway:     providers.NewSandboxGatewayWithConfig(providers.GatewayConfig{Provider: "sandbox", Environment: "sandbox", WebhookSecret: "sec", SandboxFrontendURL: "https://app.suitee.com.br"}),
		},
	}, providers.ResolverOptions{})
	// Force breaker into half_open and ensure link generation closes it (no deadlock).
	for i := 0; i < 5; i++ {
		resolver.Breaker().RecordInfraFailure("gw-sbx-2")
	}
	resolver.Breaker().Reset("gw-sbx-2")
	if resolver.Breaker().State("gw-sbx-2") != providers.CircuitClosed {
		t.Fatalf("expected breaker closed after reset")
	}
	svc := NewChargeService(repo, nil).WithGatewayResolver(resolver)
	if _, err := svc.GeneratePaymentLink(ctx, "tenant-1", ch.ID); err != nil {
		t.Fatalf("GeneratePaymentLink partial: %v", err)
	}
}
