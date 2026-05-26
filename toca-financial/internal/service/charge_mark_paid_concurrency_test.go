package service

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/domain/valueobjects"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// lockingMockChargeRepo simulates the SELECT ... FOR UPDATE row lock provided
// by the Postgres repo. It implements chargeLockingRepo so the service path
// MarkPaidByGateway exercises the locked branch — without a real database the
// in-process sync.Mutex stands in for Postgres's row-level lock and reproduces
// the same contract: at most one caller observes the row in its PENDING state.
//
// We embed the test-suite's existing mockChargeRepo so this stub satisfies the
// full RepositoryInterface (the service holds the repo by interface type),
// while overriding the locking behavior with our own state machine.
type lockingMockChargeRepo struct {
	*mockChargeRepo
	mu             sync.Mutex
	current        *charge.Charge
	appliedCalls   atomic.Int32
	idempotentHits atomic.Int32
	enterDelay     time.Duration
}

func (m *lockingMockChargeRepo) MarkPaidWithLock(ctx context.Context, tenantID, chargeID string, paidAt time.Time, paidAmount float64, paymentMethod, externalRef string) (bool, *charge.Charge, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	// Optional pause inside the critical section so the second goroutine has
	// time to queue up behind the lock. Without it, the goroutines may
	// serialize naturally on a single core and obscure the race we are
	// validating.
	if m.enterDelay > 0 {
		time.Sleep(m.enterDelay)
	}

	if m.current == nil {
		// Mirror the Postgres "not found" path. The test seeds m.current so
		// this branch is not expected during the happy path.
		return false, nil, nil
	}

	if m.current.Status == charge.StatusPaid {
		m.idempotentHits.Add(1)
		out := *m.current
		return false, &out, nil
	}

	now := paidAt
	money := valueobjects.NewMoneyFromFloat(paidAmount)
	m.current.PaidAt = &now
	m.current.PaidAmount = &money
	m.current.PaymentMethod = paymentMethod
	if externalRef != "" {
		m.current.PaymentExternalRef = externalRef
	}
	if paidAmount >= m.current.TotalAmount.Float() {
		m.current.Status = charge.StatusPaid
	} else {
		m.current.Status = charge.StatusPartiallyPaid
	}
	m.current.UpdatedAt = time.Now()

	m.appliedCalls.Add(1)
	out := *m.current
	return true, &out, nil
}

// TestMarkPaidByGateway_ConcurrentCallersSettleOnce reproduces the production
// race where two pods (reconciliation poller + billing.paid webhook, or two
// reconciliation pods in a multi-replica deployment) hit the same charge at
// the same time. The repository's MarkPaidWithLock must guarantee that only
// one settlement actually applies, so downstream side effects (audit
// "charge.paid", commission PayByDealID, payout orchestration) fire exactly
// once and the ledger never doubles.
//
// We launch N goroutines that all call MarkPaidByGateway on the same charge,
// and assert:
//   - exactly one call returns "applied" (lockingMockChargeRepo.appliedCalls == 1),
//   - the remaining N-1 calls observe the post-PAID row idempotently,
//   - none of the calls returns an error,
//   - the final stored Status is PAID.
func TestMarkPaidByGateway_ConcurrentCallersSettleOnce(t *testing.T) {
	ctx := context.Background()
	seed, err := charge.New("contract-1", "tenant-party-1", "owner-1", "property-1", "tenant-1", charge.TypeRent, "aluguel", "2026-05", 1500.00, time.Now().Add(72*time.Hour))
	if err != nil {
		t.Fatalf("seed charge: %v", err)
	}
	seed.AbacateCheckoutID = "ckt_abc123"

	repo := &lockingMockChargeRepo{
		mockChargeRepo: &mockChargeRepo{ch: seed},
		current:        seed,
		enterDelay:     2 * time.Millisecond,
	}
	svc := NewChargeService(repo, nil, nil)

	const goroutines = 8
	results := make([]error, goroutines)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < goroutines; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			_, err := svc.MarkPaidByGateway(ctx, seed.TenantID, seed.ID, "abacate_pay", seed.AbacateCheckoutID, time.Now(), seed.TotalAmount.Float())
			results[idx] = err
		}(i)
	}
	close(start)
	wg.Wait()

	for i, err := range results {
		if err != nil {
			t.Errorf("goroutine %d: unexpected error: %v", i, err)
		}
	}
	if got := repo.appliedCalls.Load(); got != 1 {
		t.Fatalf("expected exactly one applied settlement, got %d", got)
	}
	if got := repo.idempotentHits.Load(); got != int32(goroutines-1) {
		t.Fatalf("expected %d idempotent peer calls, got %d", goroutines-1, got)
	}
	if repo.current.Status != charge.StatusPaid {
		t.Fatalf("expected final status PAID, got %q", repo.current.Status)
	}
	if repo.current.PaymentExternalRef != seed.AbacateCheckoutID {
		t.Fatalf("expected external ref %q persisted, got %q", seed.AbacateCheckoutID, repo.current.PaymentExternalRef)
	}
}

// TestMarkPaidByGateway_FallbackWhenRepoUnlockable confirms that callers
// wiring a legacy mock repo (which does not implement chargeLockingRepo) get
// graceful degradation through the unlocked MarkPaid path. The test repo here
// is the existing mockChargeRepo, untouched.
func TestMarkPaidByGateway_FallbackWhenRepoUnlockable(t *testing.T) {
	ctx := context.Background()
	seed, err := charge.New("contract-2", "tenant-party-2", "owner-2", "property-2", "tenant-1", charge.TypeRent, "aluguel", "2026-05", 1000.00, time.Now().Add(72*time.Hour))
	if err != nil {
		t.Fatalf("seed charge: %v", err)
	}
	repo := &mockChargeRepo{ch: seed}
	svc := NewChargeService(repo, nil, nil)

	out, err := svc.MarkPaidByGateway(ctx, seed.TenantID, seed.ID, "abacate_pay", "ckt_legacy", time.Now(), seed.TotalAmount.Float())
	if err != nil {
		t.Fatalf("fallback path returned error: %v", err)
	}
	if out == nil {
		t.Fatal("fallback path returned nil charge")
	}
	if out.Status != charge.StatusPaid {
		t.Fatalf("expected PAID, got %q", out.Status)
	}
}
