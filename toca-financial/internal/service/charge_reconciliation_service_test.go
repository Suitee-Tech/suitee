package service

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/abacate"
	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
)

// reconcileMockRepo is an in-memory mock of charge.RepositoryInterface that
// emulates the parts the reconciliation/webhook cross-path test exercises:
// keyed lookup by id and by AbacateCheckoutID, a per-charge
// last_reconciled_at clock, and a ListPendingNeedsReconcile that filters on
// PENDING + lag window the same way the Postgres impl does.
type reconcileMockRepo struct {
	mu             sync.Mutex
	charges        map[string]*charge.Charge // id → charge
	reconciledAt   map[string]time.Time      // id → last_reconciled_at
	touchCalls     map[string]int            // id → touch call count
	listPendingHit int                       // ListPendingNeedsReconcile call count
}

func newReconcileMockRepo() *reconcileMockRepo {
	return &reconcileMockRepo{
		charges:      map[string]*charge.Charge{},
		reconciledAt: map[string]time.Time{},
		touchCalls:   map[string]int{},
	}
}

func (m *reconcileMockRepo) seed(c *charge.Charge) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.charges[c.ID] = c
}

func (m *reconcileMockRepo) Create(_ context.Context, c *charge.Charge) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.charges[c.ID] = c
	return nil
}
func (m *reconcileMockRepo) GetByID(_ context.Context, _, id string) (*charge.Charge, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c, ok := m.charges[id]
	if !ok {
		return nil, nil
	}
	return c, nil
}
func (m *reconcileMockRepo) GetBySourceEventID(_ context.Context, _, _ string) (*charge.Charge, error) {
	return nil, nil
}
func (m *reconcileMockRepo) Update(_ context.Context, c *charge.Charge) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.charges[c.ID] = c
	return nil
}
func (m *reconcileMockRepo) List(_ context.Context, _, _, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *reconcileMockRepo) ListByPartyIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *reconcileMockRepo) ListByLeadIDs(_ context.Context, _ string, _ []string, _, _ string, _, _ int64) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *reconcileMockRepo) Search(_ context.Context, _ string, _ charge.SearchFilter) ([]*charge.Charge, int64, error) {
	return nil, 0, nil
}
func (m *reconcileMockRepo) ListOverdue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *reconcileMockRepo) BulkUpdateStatus(_ context.Context, _ string, _ []string, _ charge.Status) error {
	return nil
}
func (m *reconcileMockRepo) ListByIDs(_ context.Context, _ string, _ []string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *reconcileMockRepo) ListPendingPastDue(_ context.Context, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *reconcileMockRepo) ListDistinctTenantIDs(_ context.Context) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	seen := map[string]struct{}{}
	out := []string{}
	for _, c := range m.charges {
		if _, ok := seen[c.TenantID]; ok {
			continue
		}
		seen[c.TenantID] = struct{}{}
		out = append(out, c.TenantID)
	}
	return out, nil
}
func (m *reconcileMockRepo) ListByDealAndCustomer(_ context.Context, _, _, _ string) ([]*charge.Charge, error) {
	return nil, nil
}
func (m *reconcileMockRepo) AgingReport(_ context.Context, _ string) ([]charge.AgingBucket, error) {
	return nil, nil
}
func (m *reconcileMockRepo) GetDelinquencyStats(_ context.Context, _ string) (*charge.DelinquencyStats, error) {
	return nil, nil
}

// ListPendingNeedsReconcile mirrors the Postgres semantics: tenant-scoped,
// PENDING charges where last_reconciled_at is NULL or older than
// sinceMinutes. That's what the cross-path idempotency contract actually
// guarantees, so the test exercises it here rather than just verifying the
// SQL string.
func (m *reconcileMockRepo) ListPendingNeedsReconcile(_ context.Context, tenantID string, sinceMinutes int, batchLimit int64) ([]*charge.Charge, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.listPendingHit++
	if sinceMinutes <= 0 {
		sinceMinutes = 60
	}
	cutoff := time.Now().Add(-time.Duration(sinceMinutes) * time.Minute)
	out := []*charge.Charge{}
	for _, c := range m.charges {
		if c.TenantID != tenantID {
			continue
		}
		if c.Status != charge.StatusPending {
			continue
		}
		if r, ok := m.reconciledAt[c.ID]; ok && !r.Before(cutoff) {
			continue
		}
		out = append(out, c)
		if batchLimit > 0 && int64(len(out)) >= batchLimit {
			break
		}
	}
	return out, nil
}
func (m *reconcileMockRepo) TouchReconciledAt(_ context.Context, _ , chargeID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.reconciledAt[chargeID] = time.Now()
	m.touchCalls[chargeID]++
	return nil
}

// GetByAbacateCheckoutID is an optional capability ChargeService probes for
// via interface assertion (chargeCheckoutLookup). The webhook path needs it.
func (m *reconcileMockRepo) GetByAbacateCheckoutID(_ context.Context, checkoutID string) (*charge.Charge, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, c := range m.charges {
		if c.AbacateCheckoutID == checkoutID {
			return c, nil
		}
	}
	return nil, nil
}

// recordingGateway counts GetCheckout calls per checkout id so the test can
// assert "the polling pass did not fetch this checkout at all".
type recordingGateway struct {
	mu     sync.Mutex
	getHit map[string]int
	status string // status to return on every GetCheckout
}

func newRecordingGateway(status string) *recordingGateway {
	return &recordingGateway{getHit: map[string]int{}, status: status}
}

func (g *recordingGateway) CreateProduct(_ context.Context, _ abacate.ProductInput) (*abacate.Product, error) {
	return nil, nil
}
func (g *recordingGateway) CreateCheckout(_ context.Context, _ abacate.CheckoutInput) (*abacate.Checkout, error) {
	return nil, nil
}
func (g *recordingGateway) GetCheckout(_ context.Context, id string) (*abacate.Checkout, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.getHit[id]++
	return &abacate.Checkout{ID: id, Status: g.status}, nil
}

func newPendingChargeForReconcile(t *testing.T, tenantID, checkoutID string) *charge.Charge {
	t.Helper()
	c, err := charge.New("contract-1", "party-1", "owner-1", "prop-1", tenantID,
		charge.TypeRent, "rent", "2026-05", 1000.0, time.Now().Add(24*time.Hour))
	if err != nil {
		t.Fatalf("seed charge: %v", err)
	}
	c.AbacateCheckoutID = checkoutID
	return c
}

// TestCrossPathIdempotency_WebhookThenReconcile is the load-bearing test for
// migration 20260527120200. It exercises the exact sequence the migration
// was written to make safe: a billing.paid webhook arrives at T, stamps
// last_reconciled_at; the reconciliation tick fires at T+δ (δ < 60min).
//
// Before this change the tick would re-call MarkPaid via the polling path
// and double-write the ledger. With the change in place,
// ListPendingNeedsReconcile filters the row out and the gateway is never
// even queried for that checkout id.
func TestCrossPathIdempotency_WebhookThenReconcile(t *testing.T) {
	const tenantID = "tenant-x"
	const checkoutID = "chk_cross_path"

	repo := newReconcileMockRepo()
	gateway := newRecordingGateway("PAID")
	cs := NewChargeService(repo, gateway, nil)
	recon := NewChargeReconciliationService(repo, cs, gateway).WithInterval(30 * time.Minute)

	c := newPendingChargeForReconcile(t, tenantID, checkoutID)
	repo.seed(c)

	// --- Webhook half: billing.paid arrives, ChargeService marks the charge
	// paid AND stamps last_reconciled_at as part of MarkPaidByCheckoutID.
	matched, err := cs.MarkPaidByCheckoutID(context.Background(), checkoutID, "PIX")
	if err != nil {
		t.Fatalf("webhook MarkPaidByCheckoutID: %v", err)
	}
	if !matched {
		t.Fatal("expected the webhook to match the seeded charge by checkout id")
	}
	if got := repo.touchCalls[c.ID]; got != 1 {
		t.Fatalf("webhook should have touched reconciled_at exactly once, got %d", got)
	}
	if _, stamped := repo.reconciledAt[c.ID]; !stamped {
		t.Fatal("webhook did not stamp last_reconciled_at")
	}

	// Webhook also flipped the status to PAID — but reset to PENDING for the
	// rest of the test so we're explicitly checking the "still pending"
	// branch of the cross-path window, which is the real concern (the bug
	// was double-applying MarkPaid, not double-marking a PAID row).
	c.Status = charge.StatusPending

	// --- Reconcile half: tick fires within the 60-minute window. The
	// polling selector must skip the row even though its status is PENDING,
	// because the webhook just touched it.
	recon.runOnce(context.Background(), "test-tick")

	if repo.listPendingHit == 0 {
		t.Fatal("reconcile loop did not call ListPendingNeedsReconcile")
	}
	if g := gateway.getHit[checkoutID]; g != 0 {
		t.Fatalf("polling path should have skipped recently-touched charge, but gateway was called %d times", g)
	}
	// touchCalls stays at 1 (webhook only) — the polling pass produced no
	// candidates, so no second touch.
	if got := repo.touchCalls[c.ID]; got != 1 {
		t.Fatalf("expected reconcile to skip touched charge; touch calls=%d", got)
	}
}

// TestReconcileTouchesEveryProcessedCharge covers the "passei aqui" half of
// the contract: when reconcile *does* pick up a charge (because it hasn't
// been touched yet) and Abacate returns a definitive answer, the loop must
// stamp last_reconciled_at even when status didn't change. Otherwise the
// next tick would re-poll the same row forever.
func TestReconcileTouchesEveryProcessedCharge(t *testing.T) {
	const tenantID = "tenant-y"
	const checkoutID = "chk_still_pending"

	repo := newReconcileMockRepo()
	gateway := newRecordingGateway("PENDING") // Abacate says: not paid yet.
	cs := NewChargeService(repo, gateway, nil)
	recon := NewChargeReconciliationService(repo, cs, gateway)

	c := newPendingChargeForReconcile(t, tenantID, checkoutID)
	repo.seed(c)

	recon.runOnce(context.Background(), "test-tick")

	if g := gateway.getHit[checkoutID]; g != 1 {
		t.Fatalf("expected reconcile to query gateway once for fresh charge, got %d", g)
	}
	if got := repo.touchCalls[c.ID]; got != 1 {
		t.Fatalf("expected reconcile to stamp last_reconciled_at after a definitive Abacate answer, got %d touch calls", got)
	}
	if c.Status != charge.StatusPending {
		t.Fatalf("status should remain PENDING when Abacate reports PENDING, got %s", c.Status)
	}

	// A second immediate tick must skip the just-touched row.
	recon.runOnce(context.Background(), "test-tick-2")
	if g := gateway.getHit[checkoutID]; g != 1 {
		t.Fatalf("second tick should have skipped the row, gateway calls jumped to %d", g)
	}
}

// TestReconcileSkipsOnGatewayError covers the inverse: when Abacate errors
// out, the loop must NOT touch — we want the next tick to retry instead of
// silently dropping the charge for an hour.
func TestReconcileSkipsOnGatewayError(t *testing.T) {
	const tenantID = "tenant-z"
	const checkoutID = "chk_gateway_blip"

	repo := newReconcileMockRepo()
	gateway := &errorGateway{}
	cs := NewChargeService(repo, gateway, nil)
	recon := NewChargeReconciliationService(repo, cs, gateway)

	c := newPendingChargeForReconcile(t, tenantID, checkoutID)
	repo.seed(c)

	recon.runOnce(context.Background(), "test-tick")

	if got := repo.touchCalls[c.ID]; got != 0 {
		t.Fatalf("gateway error must not stamp last_reconciled_at, got %d touch calls", got)
	}
}

type errorGateway struct{}

func (g *errorGateway) CreateProduct(_ context.Context, _ abacate.ProductInput) (*abacate.Product, error) {
	return nil, nil
}
func (g *errorGateway) CreateCheckout(_ context.Context, _ abacate.CheckoutInput) (*abacate.Checkout, error) {
	return nil, nil
}
func (g *errorGateway) GetCheckout(_ context.Context, _ string) (*abacate.Checkout, error) {
	return nil, context.DeadlineExceeded
}
