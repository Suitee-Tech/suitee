package services

import (
	"context"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/providers"
	"github.com/oginoino/toca/toca-financial/internal/repositories"
)

// paymentLinkCanceller is implemented by providers that support remote
// payment-link cancellation (Asaas, Stripe, Pagar.me, Mercado Pago, Sandbox).
type paymentLinkCanceller interface {
	CancelPaymentLink(ctx context.Context, externalID string) error
}

type PendingActionsStore interface {
	ClaimDue(ctx context.Context, workerID string, limit int, lease time.Duration, now time.Time) ([]repositories.PendingGatewayAction, error)
	MarkCompleted(ctx context.Context, tenantID, id string, now time.Time) error
	MarkRetry(ctx context.Context, tenantID, id, lastErr string, nextRetryAt time.Time) error
	MarkFailedPermanent(ctx context.Context, tenantID, id, lastErr string) error
}

type fencedPendingActionsStore interface {
	PromoteStuckLeases(ctx context.Context, now time.Time) (int64, error)
	MarkCompletedFenced(ctx context.Context, tenantID, id, workerID string, now time.Time) error
	MarkNotSupportedFenced(ctx context.Context, tenantID, id, workerID, note string, now time.Time) error
	MarkRetryFenced(ctx context.Context, tenantID, id, workerID, lastErr string, nextRetryAt time.Time) error
	MarkFailedPermanentFenced(ctx context.Context, tenantID, id, workerID, lastErr string) error
}

// PaymentGatewayPendingActionsWorker drains financial.payment_gateway_pending_actions
// using short lease transactions; remote PSP HTTP calls always execute OUTSIDE
// any SQL transaction to protect toca-financial's tiny ServicePool (max 2 conns).
type PaymentGatewayPendingActionsWorker struct {
	store    PendingActionsStore
	resolver *providers.GatewayResolver
	workerID string
	interval time.Duration
	lease    time.Duration
	now      func() time.Time

	wg sync.WaitGroup
}

func NewPaymentGatewayPendingActionsWorker(store PendingActionsStore, resolver *providers.GatewayResolver, workerID string) *PaymentGatewayPendingActionsWorker {
	if strings.TrimSpace(workerID) == "" {
		workerID = fmt.Sprintf("pg-worker-%d", time.Now().UnixNano())
	}
	return &PaymentGatewayPendingActionsWorker{
		store:    store,
		resolver: resolver,
		workerID: workerID,
		interval: 15 * time.Second,
		lease:    2 * time.Minute,
		now:      time.Now,
	}
}

func (w *PaymentGatewayPendingActionsWorker) Start(ctx context.Context) {
	if w == nil || w.store == nil || w.resolver == nil {
		return
	}
	w.wg.Add(1)
	go func() {
		defer w.wg.Done()
		ticker := time.NewTicker(w.interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				w.ProcessOnce(ctx, 4)
			}
		}
	}()
}

func (w *PaymentGatewayPendingActionsWorker) Wait() {
	if w == nil {
		return
	}
	w.wg.Wait()
}

func (w *PaymentGatewayPendingActionsWorker) ProcessOnce(ctx context.Context, limit int) int {
	if w == nil || w.store == nil || w.resolver == nil {
		return 0
	}
	now := w.now().UTC()
	if fenced, ok := w.store.(fencedPendingActionsStore); ok {
		if promoted, pErr := fenced.PromoteStuckLeases(ctx, now); pErr != nil {
			log.Printf("[PaymentGatewayPendingActionsWorker] promote stuck leases failed: %v", pErr)
		} else if promoted > 0 {
			log.Printf("[PaymentGatewayPendingActionsWorker] promoted %d stuck processing leases to failed_permanent", promoted)
		}
	}
	actions, err := w.store.ClaimDue(ctx, w.workerID, limit, w.lease, now)
	if err != nil {
		log.Printf("[PaymentGatewayPendingActionsWorker] claim failed: %v", err)
		return 0
	}
	processed := 0
	for _, action := range actions {
		if ctx.Err() != nil {
			break
		}
		w.handleAction(ctx, action)
		processed++
	}
	return processed
}

func (w *PaymentGatewayPendingActionsWorker) handleAction(ctx context.Context, action repositories.PendingGatewayAction) {
	now := w.now().UTC()
	fenced, hasFence := w.store.(fencedPendingActionsStore)

	resolved, err := w.resolver.ResolveByID(ctx, action.TenantID, action.GatewayConfigID)
	if err != nil || resolved == nil || resolved.Gateway == nil {
		w.failAction(ctx, action, now, SanitizeWebhookError(fmt.Sprintf("resolve gateway %s: %v", action.GatewayConfigID, err)))
		return
	}
	canceller, ok := resolved.Gateway.(paymentLinkCanceller)
	if !ok {
		note := "provedor não suporta cancelamento remoto automático"
		if hasFence {
			if mErr := fenced.MarkNotSupportedFenced(ctx, action.TenantID, action.ID, w.workerID, note, now); mErr != nil {
				log.Printf("[PaymentGatewayPendingActionsWorker] mark not_supported failed id=%s: %v", action.ID, mErr)
			}
			return
		}
		if mErr := w.store.MarkCompleted(ctx, action.TenantID, action.ID, now); mErr != nil {
			log.Printf("[PaymentGatewayPendingActionsWorker] mark completed failed id=%s: %v", action.ID, mErr)
		}
		return
	}

	callCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	err = canceller.CancelPaymentLink(callCtx, action.ExternalID)
	cancel()

	if err == nil || isIdempotentCancelError(err) {
		if hasFence {
			if mErr := fenced.MarkCompletedFenced(ctx, action.TenantID, action.ID, w.workerID, now); mErr != nil {
				log.Printf("[PaymentGatewayPendingActionsWorker] mark completed failed id=%s: %v", action.ID, mErr)
			}
			return
		}
		if mErr := w.store.MarkCompleted(ctx, action.TenantID, action.ID, now); mErr != nil {
			log.Printf("[PaymentGatewayPendingActionsWorker] mark completed failed id=%s: %v", action.ID, mErr)
		}
		return
	}

	w.failAction(ctx, action, now, SanitizeWebhookError(err.Error()))
}

func (w *PaymentGatewayPendingActionsWorker) failAction(ctx context.Context, action repositories.PendingGatewayAction, now time.Time, errMsg string) {
	fenced, hasFence := w.store.(fencedPendingActionsStore)
	if action.Attempts >= action.MaxAttempts {
		if hasFence {
			if err := fenced.MarkFailedPermanentFenced(ctx, action.TenantID, action.ID, w.workerID, errMsg); err != nil {
				log.Printf("[PaymentGatewayPendingActionsWorker] mark failed_permanent id=%s: %v", action.ID, err)
			}
			return
		}
		if err := w.store.MarkFailedPermanent(ctx, action.TenantID, action.ID, errMsg); err != nil {
			log.Printf("[PaymentGatewayPendingActionsWorker] mark failed_permanent id=%s: %v", action.ID, err)
		}
		return
	}
	backoff := time.Duration(30<<uint(min(action.Attempts, 6))) * time.Second
	if backoff > 30*time.Minute {
		backoff = 30 * time.Minute
	}
	if hasFence {
		if err := fenced.MarkRetryFenced(ctx, action.TenantID, action.ID, w.workerID, errMsg, now.Add(backoff)); err != nil {
			log.Printf("[PaymentGatewayPendingActionsWorker] mark retry id=%s: %v", action.ID, err)
		}
		return
	}
	if err := w.store.MarkRetry(ctx, action.TenantID, action.ID, errMsg, now.Add(backoff)); err != nil {
		log.Printf("[PaymentGatewayPendingActionsWorker] mark retry id=%s: %v", action.ID, err)
	}
}

// isIdempotentCancelError only recognizes explicit HTTP 404/410 status errors
// (broad substring matching on raw PSP bodies caused false positives on
// "Customer already deleted" / "API key already expired"). All adapters already
// return nil directly for HTTP 404/410 responses.
func isIdempotentCancelError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(strings.TrimSpace(err.Error()))
	return strings.HasPrefix(msg, "http 404") ||
		strings.HasPrefix(msg, "http 410") ||
		strings.Contains(msg, "cancel http 404") ||
		strings.Contains(msg, "cancel http 410") ||
		strings.Contains(msg, "expire http 404") ||
		strings.Contains(msg, "expire http 410")
}
