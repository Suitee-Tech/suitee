package services

import (
	"context"
	"errors"
	"testing"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-sites/internal/domain/site"
)

type atomicFaultListingRepo struct {
	*fakeListings
	failOnce atomicFailMode
	txCalls  int
}

type atomicFailMode int

const (
	atomicFailNone atomicFailMode = iota
	atomicFailOutboxOnPublish
	atomicFailOutboxOnUnpublish
)

func (a *atomicFaultListingRepo) UpsertWithOutbox(
	ctx context.Context,
	l *site.Listing,
	docID string,
	buildEvent func(saved *site.Listing) events.Event,
) (*site.Listing, error) {
	a.txCalls++
	if a.failOnce == atomicFailOutboxOnPublish {
		a.failOnce = atomicFailNone
		return nil, errors.New("outbox insert failed")
	}
	saved, err := a.fakeListings.Upsert(ctx, l)
	if err != nil {
		return nil, err
	}
	if docID != "" {
		_ = a.fakeListings.SetPayloadDocID(ctx, l.TenantID, saved.ID, docID)
		saved.PayloadDocID = docID
	}
	_ = buildEvent(saved)
	return saved, nil
}

func (a *atomicFaultListingRepo) MarkUnpublishedWithOutbox(
	ctx context.Context,
	tenantID, propertyID string,
	buildEvent func(l *site.Listing) events.Event,
) (*site.Listing, error) {
	a.txCalls++
	if a.failOnce == atomicFailOutboxOnUnpublish {
		a.failOnce = atomicFailNone
		return nil, errors.New("outbox insert failed")
	}
	saved, err := a.fakeListings.MarkUnpublished(ctx, tenantID, propertyID)
	if err != nil {
		return nil, err
	}
	_ = buildEvent(saved)
	return saved, nil
}

func TestSyncPublish_OutboxFailureRollsBackAtomicTxAndRetriesCleanly(t *testing.T) {
	sites := newFakeSites()
	sites.byTenant[testTenant] = enabledSite()
	listings := &atomicFaultListingRepo{fakeListings: newFakeListings(), failOnce: atomicFailOutboxOnPublish}
	coreSource := &fakeCore{property: eligibleProperty()}
	projection := &fakeProjection{}
	bus := &fakeBus{}
	svc := NewSyncService(sites, listings, coreSource, projection, bus, "imoveis.suitee.com.br", "https")

	if err := svc.SyncProperty(context.Background(), testTenant, testProperty); err == nil {
		t.Fatal("expected outbox error to bubble up for retry")
	}
	if _, err := listings.GetByProperty(context.Background(), testTenant, testProperty); err == nil {
		t.Fatal("listing must NOT remain published when atomic outbox insert failed")
	}
	// Retry succeeds atomically on the next delivery
	if err := svc.SyncProperty(context.Background(), testTenant, testProperty); err != nil {
		t.Fatalf("retry SyncProperty failed: %v", err)
	}
	saved, err := listings.GetByProperty(context.Background(), testTenant, testProperty)
	if err != nil || saved.Status != site.ListingPublished || listings.txCalls != 2 {
		t.Fatalf("expected clean publish on retry (txCalls=%d, err=%v, saved=%+v)", listings.txCalls, err, saved)
	}
}

func TestSyncUnpublish_OutboxFailureCompensatesWithoutLosingEvent(t *testing.T) {
	f := newSyncFixture()
	if err := f.service.SyncProperty(context.Background(), testTenant, testProperty); err != nil {
		t.Fatalf("initial publish: %v", err)
	}

	// Simulate non-atomic fallback where PublishReliable fails during unpublish:
	// listing must revert to published so the subsequent retry detects wasPublished=true and retries event.
	f.core.property.Status = "draft"
	f.bus.err = errors.New("bus down")
	if err := f.service.SyncProperty(context.Background(), testTenant, testProperty); err == nil {
		t.Fatal("expected publish error on unpublish")
	}
	cur, err := f.listings.GetByProperty(context.Background(), testTenant, testProperty)
	if err != nil || cur.Status != site.ListingPublished {
		t.Fatalf("listing must revert to published on non-tx outbox failure so retry re-emits event, got status=%v err=%v", cur.Status, err)
	}
}

func TestSiteService_SavePropagatesListPagesError(t *testing.T) {
	sites := newFakeSites()
	sites.byTenant[testTenant] = enabledSite()
	listings := newFakeListings()

	errRepo := &listPagesErrSiteRepo{fakeSites: sites, err: errors.New("db read timeout")}
	svc2 := NewSiteService(errRepo, listings, &fakeEngagement{}, &fakeProjection{}, "imoveis.suitee.com.br", "https")

	if _, err := svc2.Save(context.Background(), testTenant, SaveSiteInput{Name: "Cariri", Slug: "cariri"}); err == nil {
		t.Fatal("expected Save to propagate ListPages error instead of silently ignoring it")
	}
}

type listPagesErrSiteRepo struct {
	*fakeSites
	err error
}

func (r *listPagesErrSiteRepo) ListPages(context.Context, string, string) ([]site.Page, error) {
	return nil, r.err
}
