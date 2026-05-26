package service

import (
	"context"
	"log"
	"sync"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// ChargeReconciliationService periodically polls Abacate Pay for the
// current status of PENDING charges whose checkout id is known. The
// primary path for status updates is the billing.paid webhook, but
// webhooks can be lost — network blips, signature drift on key rotation,
// a misconfigured ingress. This service is the safety net that brings
// laggy charges back in sync.
//
// Pattern mirrors DelinquencyService.Start: in-process goroutine, ticker
// every interval, advisory-lock guarded so multi-pod deployments don't
// double-process. The window is bounded (due_date > now - retentionDays)
// so we don't keep paying API calls on truly abandoned charges.
type ChargeReconciliationService struct {
	chargeRepo    charge.RepositoryInterface
	chargeService *ChargeService
	gateway       AbacatePayGateway
	db            *database.PostgresDB

	interval      time.Duration
	retentionDays int
	batchLimit    int

	mu      sync.Mutex
	running bool
	stopCh  chan struct{}
}

const reconciliationLockKey = "toca-financial.charge_reconciliation.tick"

// NewChargeReconciliationService wires the service with safe defaults:
// 30-minute ticker, 7-day retention, 200-charge batch per tick. Override
// any of these via the setters before Start().
func NewChargeReconciliationService(chargeRepo charge.RepositoryInterface, chargeService *ChargeService, gateway AbacatePayGateway) *ChargeReconciliationService {
	return &ChargeReconciliationService{
		chargeRepo:    chargeRepo,
		chargeService: chargeService,
		gateway:       gateway,
		interval:      30 * time.Minute,
		retentionDays: 7,
		batchLimit:    200,
		stopCh:        make(chan struct{}),
	}
}

func (s *ChargeReconciliationService) WithDB(db *database.PostgresDB) *ChargeReconciliationService {
	s.db = db
	return s
}

func (s *ChargeReconciliationService) WithInterval(d time.Duration) *ChargeReconciliationService {
	if d > 0 {
		s.interval = d
	}
	return s
}

// Start begins the background reconciliation loop. Safe to call multiple
// times — subsequent calls are no-ops while the loop is running.
func (s *ChargeReconciliationService) Start() {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return
	}
	s.running = true
	s.mu.Unlock()

	go func() {
		log.Println("[Charge Reconciliation] Started")
		s.runOnce(context.Background(), "initial")

		ticker := time.NewTicker(s.interval)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				s.runOnce(context.Background(), "tick")
			case <-s.stopCh:
				log.Println("[Charge Reconciliation] Stopped")
				return
			}
		}
	}()
}

func (s *ChargeReconciliationService) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.running {
		close(s.stopCh)
		s.running = false
	}
}

// runOnce executes a single reconciliation pass with advisory lock if
// available. Errors are logged but never propagated — the loop must stay
// alive across blips.
func (s *ChargeReconciliationService) runOnce(ctx context.Context, label string) {
	if s.gateway == nil {
		return
	}
	if s.db != nil {
		lockRes, releaser, err := s.db.TryAdvisoryLock(ctx, reconciliationLockKey)
		if err != nil {
			log.Printf("[Charge Reconciliation] %s: advisory lock error: %v", label, err)
			return
		}
		defer func() {
			if releaser != nil {
				_ = releaser.Release(ctx)
			}
		}()
		if !lockRes.Acquired {
			return // another pod will run this tick
		}
	}

	tenantIDs, err := s.chargeRepo.ListDistinctTenantIDs(ctx)
	if err != nil {
		log.Printf("[Charge Reconciliation] %s: list tenants failed: %v", label, err)
		return
	}
	cutoff := time.Now().AddDate(0, 0, -s.retentionDays)
	for _, tenantID := range tenantIDs {
		s.reconcileTenant(ctx, tenantID, cutoff)
	}
}

// reconcileSinceMinutes is the lag window used by ListPendingNeedsReconcile:
// charges touched (by webhook or a prior tick) within the last
// reconcileSinceMinutes are skipped. Slightly larger than the 30-minute
// interval so a slow tick doesn't re-process rows the previous tick already
// stamped.
const reconcileSinceMinutes = 60

func (s *ChargeReconciliationService) reconcileTenant(ctx context.Context, tenantID string, cutoff time.Time) {
	charges, err := s.chargeRepo.ListPendingNeedsReconcile(ctx, tenantID, reconcileSinceMinutes, int64(s.batchLimit))
	if err != nil {
		log.Printf("[Charge Reconciliation] tenant %s: list pending failed: %v", tenantID, err)
		return
	}
	for _, c := range charges {
		if c.AbacateCheckoutID == "" {
			continue
		}
		if c.DueDate.Before(cutoff) {
			continue
		}
		checkout, err := s.gateway.GetCheckout(ctx, c.AbacateCheckoutID)
		if err != nil {
			// Abacate API hiccup — leave last_reconciled_at untouched so the
			// next tick retries this row instead of skipping it.
			continue
		}
		if checkout == nil {
			continue
		}
		if checkout.Status == "PAID" {
			// We don't always have the precise paidAmount from the checkout
			// shape — use the charge total as the source of truth.
			amount := c.TotalAmount.Float()
			// MarkPaidByGateway uses SELECT ... FOR UPDATE so a peer pod that
			// reaches the same row in parallel — either via another tick of
			// this loop or via the billing.paid webhook handler — observes the
			// post-settlement state and short-circuits without re-emitting
			// audit / payout orchestration. externalRef pins the PSP checkout
			// id that confirmed the payment.
			if _, err := s.chargeService.MarkPaidByGateway(ctx, tenantID, c.ID, "abacate_pay", c.AbacateCheckoutID, time.Now(), amount); err != nil {
				log.Printf("[Charge Reconciliation] mark paid failed for charge %s: %v", c.ID, err)
				// MarkPaidByGateway failed — don't stamp reconciled, retry next tick.
				continue
			}
		}
		// Definitive answer from Abacate (PAID-and-applied or not-yet-paid) —
		// stamp last_reconciled_at so we don't re-poll this charge within the
		// reconcileSinceMinutes window. Closes the polling half of cross-path
		// idempotency with the billing.paid webhook.
		if err := s.chargeRepo.TouchReconciledAt(ctx, tenantID, c.ID); err != nil {
			log.Printf("[Charge Reconciliation] touch reconciled_at failed for charge %s: %v", c.ID, err)
		}
	}
}
